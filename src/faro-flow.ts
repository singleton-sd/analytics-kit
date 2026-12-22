import type { FaroFailureInput } from './faro.js';

type FlowReporter = (flow: string, input: FaroFailureInput) => void;

let reporter: FlowReporter | undefined;

/** `faro.ts` registers itself, so that code which only reports does not import the Faro SDK. */
export function setFlowReporter(next: FlowReporter | undefined): void {
  reporter = next;
}

/** Does nothing until `configureFaroReporting` was called. */
export function reportFlow(flow: string, input: FaroFailureInput): void {
  reporter?.(flow, input);
}
