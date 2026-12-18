import { RULES } from "./rules.js";
import type { AnalysisResult, Severity } from "./types.js";

function toSarifLevel(severity: Severity): "error" | "warning" | "note" {
  if (severity === "error") return "error";
  if (severity === "warning") return "warning";
  return "note";
}

export interface SarifLog {
  $schema: string;
  version: "2.1.0";
  runs: Array<{
    tool: {
      driver: {
        name: string;
        version: string;
        informationUri: string;
        rules: Array<{
          id: string;
          name: string;
          shortDescription: { text: string };
          fullDescription: { text: string };
          help: { text: string };
          defaultConfiguration: { level: "error" | "warning" | "note" };
        }>;
      };
    };
    results: Array<{
      ruleId: string;
      level: "error" | "warning" | "note";
      message: { text: string };
      locations: Array<{
        physicalLocation: {
          artifactLocation: { uri: string };
          region: {
            startLine: number;
            startColumn: number;
            endLine: number;
            endColumn: number;
          };
        };
      }>;
    }>;
  }>;
}

export function toSarif(results: AnalysisResult[], toolVersion = "1.0.0"): SarifLog {
  const sarifResults = results.flatMap((res) =>
    res.diagnostics.map((d) => ({
      ruleId: d.ruleId,
      level: toSarifLevel(d.severity),
      message: { text: `${d.message} Fix: ${d.suggestion}` },
      locations: [
        {
          physicalLocation: {
            artifactLocation: { uri: res.file.replace(/\\/g, "/") },
            region: {
              startLine: Math.max(1, d.line),
              startColumn: Math.max(1, d.column),
              endLine: Math.max(1, d.endLine),
              endColumn: Math.max(1, d.endColumn),
            },
          },
        },
      ],
    }))
  );

  return {
    $schema: "https://json.schemastore.org/sarif-2.1.0.json",
    version: "2.1.0",
    runs: [
      {
        tool: {
          driver: {
            name: "TaoEVM Guard",
            version: toolVersion,
            informationUri: "https://github.com/Terrakin99/taoevm-guard",
            rules: RULES.map((r) => ({
              id: r.id,
              name: r.title,
              shortDescription: { text: r.title },
              fullDescription: { text: r.summary },
              help: { text: r.fixGuidance },
              defaultConfiguration: { level: toSarifLevel(r.severity) },
            })),
          },
        },
        results: sarifResults,
      },
    ],
  };
}
