import type { Database } from "../db/index.js";
import { NotFoundError } from "../lib/errors.js";
import {
	type DetectSpansInput,
	type EntitySpan,
	entityService,
} from "./entity.service.js";

export type DetectorFn = (
	db: Database,
	input: DetectSpansInput,
) => Promise<EntitySpan[]>;

const detectors = new Map<string, DetectorFn>();

export const detectorRegistry = {
	register(type: string, detector: DetectorFn): void {
		detectors.set(type, detector);
	},

	async detect(
		db: Database,
		type: string,
		input: DetectSpansInput,
	): Promise<EntitySpan[]> {
		const detector = detectors.get(type);
		if (!detector) throw new NotFoundError("Detector", type);
		return detector(db, input);
	},
};

detectorRegistry.register("entity", (db, input) =>
	entityService.detectSpans(db, input),
);
