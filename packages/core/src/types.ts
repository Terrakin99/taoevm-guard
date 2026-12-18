export type Severity = "error" | "warning" | "info";

export interface AbiParam {
  name: string;
  type: string;
  components?: AbiParam[];
}

export interface PrecompileFunction {
  name: string;
  signature: string;
  selector: string;
  stateMutability: "pure" | "view" | "nonpayable" | "payable" | string;
  inputs: AbiParam[];
  outputs: AbiParam[];
}

export interface PrecompileEntry {
  structName: string;
  moduleName: string;
  interfaceName: string;
  category: "subtensor" | "substrate-crypto";
  index: number;
  shortAddress: string;
  address: string;
  acceptsForeignFrame: boolean;
  abiFile: string | null;
  solFile: string | null;
  functionCount: number;
  functions: PrecompileFunction[];
}

export interface PrecompileRegistryData {
  schemaVersion: number;
  sourceRepo: string;
  commit: string;
  syncedFrom: string;
  totalPrecompiles: number;
  subtensorPrecompiles: number;
  totalFunctions: number;
  precompiles: PrecompileEntry[];
}

export interface RuleDefinition {
  id: string;
  title: string;
  severity: Severity;
  category: "units" | "precompile" | "security" | "addressing" | "metagraph" | "staking";
  summary: string;
  fixGuidance: string;
}

export interface Diagnostic {
  ruleId: string;
  severity: Severity;
  title: string;
  message: string;
  suggestion: string;
  file: string;
  line: number;
  column: number;
  endLine: number;
  endColumn: number;
  snippet: string;
}

export interface AnalysisResult {
  file: string;
  durationMs: number;
  diagnostics: Diagnostic[];
  errorCount: number;
  warningCount: number;
  infoCount: number;
  precompilesReferenced: string[];
}

export interface FixtureContract {
  id: string;
  name: string;
  summary: string;
  expectedRuleIds: string[];
  vulnerableSource: string;
  fixedSource: string;
}
