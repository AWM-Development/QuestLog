import { describe, expect, it } from "vitest";
import { createAttemptLimiter } from "./attempt-limiter.js";

const MINUTE = 60 * 1000;

function setup() {
	const clock = { now: 0 };
	const limiter = createAttemptLimiter({ now: () => clock.now });
	const fail = (key: string, times: number) => {
		for (let i = 0; i < times; i++) limiter.recordFailure(key);
	};
	return { clock, limiter, fail };
}

describe("attempt limiter", () => {
	it("allows a client with fewer than 10 failures", () => {
		const { limiter, fail } = setup();
		fail("a", 9);
		expect(limiter.retryAfterSeconds("a")).toBe(0);
	});

	it("reports the seconds left once a client has 10 failures", () => {
		const { clock, limiter, fail } = setup();
		fail("a", 10);
		clock.now = 5 * MINUTE;
		expect(limiter.retryAfterSeconds("a")).toBe(10 * 60);
		expect(limiter.retryAfterSeconds("b")).toBe(0);
	});

	it("allows the client again when the window has passed", () => {
		const { clock, limiter, fail } = setup();
		fail("a", 10);
		clock.now = 15 * MINUTE - 1;
		expect(limiter.retryAfterSeconds("a")).toBe(1);
		clock.now = 15 * MINUTE;
		expect(limiter.retryAfterSeconds("a")).toBe(0);
	});

	it("clears one client's count without changing another's", () => {
		const { limiter, fail } = setup();
		fail("a", 10);
		fail("b", 10);
		limiter.clear("a");
		expect(limiter.retryAfterSeconds("a")).toBe(0);
		expect(limiter.retryAfterSeconds("b")).toBeGreaterThan(0);
	});

	it("applies a total cap of 100 failures an hour across clients", () => {
		const { clock, limiter, fail } = setup();
		for (let i = 0; i < 100; i++) fail(`client-${i}`, 1);
		expect(limiter.retryAfterSeconds("new")).toBe(60 * 60);
		limiter.clear("client-0");
		expect(limiter.retryAfterSeconds("client-0")).toBe(60 * 60);
		clock.now = 60 * MINUTE;
		expect(limiter.retryAfterSeconds("new")).toBe(0);
	});

	it("drops expired entries", () => {
		const { clock, limiter, fail } = setup();
		fail("a", 1);
		fail("b", 1);
		expect(limiter.trackedClients()).toBe(2);
		clock.now = 15 * MINUTE;
		limiter.retryAfterSeconds("c");
		expect(limiter.trackedClients()).toBe(0);
	});
});
