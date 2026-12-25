import { isIP } from "node:net";
import type { FastifyRequest } from "fastify";

/** The eight 16-bit groups of an address for which `isIP` returns 6. */
function ipv6Groups(address: string): number[] {
	const [bare = ""] = address.split("%");
	const hex = bare.replace(/(\d+)\.(\d+)\.(\d+)\.(\d+)$/, (_, a, b, c, d) =>
		[(+a << 8) | +b, (+c << 8) | +d].map((g) => g.toString(16)).join(":"),
	);
	const parse = (part: string) =>
		part ? part.split(":").map((group) => Number.parseInt(group, 16)) : [];
	const [head = "", tail] = hex.split("::");
	const start = parse(head);
	if (tail === undefined) return start;
	const end = parse(tail);
	const zeros = Array<number>(8 - start.length - end.length).fill(0);
	return [...start, ...zeros, ...end];
}

/**
 * The key an address is counted under. IPv6 is grouped by /64, the usual size
 * of one subscriber's allocation; an IPv4-mapped address counts as IPv4.
 * Anything else is returned unchanged.
 */
export function clientAddressKey(address: string): string {
	if (isIP(address) !== 6) return address;
	const groups = ipv6Groups(address);
	const mapped =
		groups.slice(0, 5).every((group) => group === 0) && groups[5] === 0xffff;
	if (mapped) {
		return groups
			.slice(6)
			.flatMap((group) => [group >> 8, group & 0xff])
			.join(".");
	}
	const prefix = groups.slice(0, 4).map((group) => group.toString(16));
	return `${prefix.join(":")}::/64`;
}

/** Not `request.ip`: with `trustProxy` that is read from `X-Forwarded-For`. `Fly-Client-IP` is set by Fly's proxy. */
export function clientKey(request: FastifyRequest): string {
	const flyClientIp = request.headers["fly-client-ip"];
	const address =
		typeof flyClientIp === "string" && flyClientIp
			? flyClientIp
			: (request.socket.remoteAddress ?? "unknown");
	return clientAddressKey(address);
}
