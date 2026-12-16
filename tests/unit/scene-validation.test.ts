import { describe, expect, it } from "vitest";
import { getStepPackets, sceneSchema } from "@/lib/scene/schema";
import { validateScene, validateSceneSemantics } from "@/lib/scene/validate";
import { makeValidScene } from "../fixtures/scenes";

function sceneWith(mutator: (scene: ReturnType<typeof makeValidScene>) => void) {
  const scene = makeValidScene();
  mutator(scene);
  return scene;
}

function expectInvalid(input: unknown, message: RegExp) {
  const result = validateScene(input);
  expect(result.success).toBe(false);
  if (!result.success) {
    expect(result.errors.join("\n")).toMatch(message);
  }
}

describe("scene schema and validation", () => {
  it("accepts a complete, internally consistent scene", () => {
    const result = validateScene(makeValidScene());
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.scene.nodes).toHaveLength(3);
      expect(result.scene.steps).toHaveLength(6);
    }
  });

  it("reports structural errors with readable paths", () => {
    expectInvalid({ title: "", template: "architecture" }, /title/i);
    const missingTitle = makeValidScene() as unknown as Record<string, unknown>;
    delete missingTitle.title;
    expectInvalid(missingTitle, /title/i);
  });

  it("enforces 6 to 14 steps, 9 nodes and 4 packets per step", () => {
    expectInvalid(sceneWith((scene) => scene.steps.pop()), /at least 6|>=6|too small/i);

    const tooManyNodes = sceneWith((scene) => {
      scene.nodes = Array.from({ length: 10 }, (_, index) => ({
        id: `node-${index}`,
        kind: "service" as const,
        label: `Node ${index}`,
        role: "Extra node",
      }));
    });
    expectInvalid(tooManyNodes, /at most 9|<=9|too big/i);

    const tooManyPackets = sceneWith((scene) => {
      scene.steps[0].packets = Array.from({ length: 5 }, () => ({
        edge: "api-worker",
        label: "job",
        type: "request" as const,
      }));
    });
    expectInvalid(tooManyPackets, /at most 4|<=4|too big/i);
  });

  it("rejects unknown node references, self loops and duplicate ids", () => {
    expectInvalid(
      sceneWith((scene) => {
        scene.edges[0].to = "ghost";
      }),
      /unknown target node/i,
    );
    expectInvalid(
      sceneWith((scene) => {
        scene.edges[0].to = "api";
      }),
      /point to itself/i,
    );
    expectInvalid(
      sceneWith((scene) => {
        scene.nodes[1].id = "api";
      }),
      /duplicate node id/i,
    );
    expectInvalid(
      sceneWith((scene) => {
        scene.edges[1].id = "api-worker";
      }),
      /duplicate edge id/i,
    );
    expectInvalid(
      sceneWith((scene) => {
        scene.steps[1].id = "s1";
      }),
      /duplicate step id/i,
    );
  });

  it("requires every node to appear in a step and active references to exist", () => {
    expectInvalid(
      sceneWith((scene) => {
        scene.steps[2].activeNodes = ["worker", "ghost"];
      }),
      /unknown active node "ghost"/i,
    );

    expectInvalid(
      sceneWith((scene) => {
        for (const step of scene.steps) {
          step.activeNodes = step.activeNodes.filter((id) => id !== "db");
          step.packets = step.packets?.filter(
            (packet) => !packet.edge.includes("db"),
          );
          step.failedNodes = step.failedNodes?.filter((id) => id !== "db");
          step.failedEdges = step.failedEdges?.filter((edge) => !edge.includes("db"));
        }
      }),
      /node "db" never appears/i,
    );

    expectInvalid(
      sceneWith((scene) => {
        scene.steps[0].activeNodes = ["api", "api", "worker"];
      }),
      /duplicate active node "api"/i,
    );
  });

  it("checks packet edges and requires both packet endpoints to be active", () => {
    expectInvalid(
      sceneWith((scene) => {
        scene.steps[0].packets![0].edge = "missing-edge";
      }),
      /unknown packet edge/i,
    );

    expectInvalid(
      sceneWith((scene) => {
        scene.steps[0].activeNodes = ["api"];
        scene.steps[0].packets = [{ edge: "api-worker", label: "job", type: "request" }];
      }),
      /packet edge "api-worker" needs both "api" and "worker" active/i,
    );

    expectInvalid(
      sceneWith((scene) => {
        scene.steps[0].packet = { edge: "api-worker", label: "job", type: "request" };
      }),
      /use either packet or packets, not both/i,
    );
  });

  it("validates failure references and keeps them active in their step", () => {
    expectInvalid(
      sceneWith((scene) => {
        scene.steps[2].failedEdges = ["nope"];
      }),
      /unknown failed edge "nope"/i,
    );

    expectInvalid(
      sceneWith((scene) => {
        scene.steps[2].failedNodes = ["api"];
      }),
      /failed node "api" must be active in step "s3"/i,
    );
  });

  it("checks code highlight lines against the source and rejects line zero", () => {
    expectInvalid(
      sceneWith((scene) => {
        scene.steps[0].code!.highlight = [1, 4];
      }),
      /highlight line 4 is outside source/i,
    );
    expectInvalid(
      sceneWith((scene) => {
        scene.steps[0].code!.highlight = [0];
      }),
      /greater than or equal to 1|>=1/i,
    );
  });

  it("checks visual block dimensions for heatmaps and comparison tables", () => {
    const badHeatmap = sceneWith((scene) => {
      scene.steps[1].visual = {
        type: "heatmap",
        title: "Attention",
        rowLabels: ["a", "b"],
        colLabels: ["a", "b"],
        values: [[0.5, 0.5]],
      };
    });
    expectInvalid(badHeatmap, /heatmap needs 2 rows/i);

    const badHeatmapRow = sceneWith((scene) => {
      scene.steps[1].visual = {
        type: "heatmap",
        title: "Attention",
        rowLabels: ["a", "b"],
        colLabels: ["a", "b"],
        values: [
          [0.5, 0.5],
          [0.2],
        ],
      };
    });
    expectInvalid(badHeatmapRow, /heatmap row 2 needs 2 columns/i);

    const badComparison = sceneWith((scene) => {
      scene.steps[5].visual = {
        type: "comparison",
        title: "Before and after",
        columns: ["A", "B"],
        rows: [{ label: "Row", cells: ["only one"] }],
      };
    });
    expectInvalid(badComparison, /comparison row "Row" needs 2 cells/i);
  });

  it("normalizes single and multiple packets with getStepPackets", () => {
    const scene = makeValidScene();
    scene.steps[0].packets = [{ edge: "api-worker", label: "job", type: "request" }];
    scene.steps[0].packet = scene.steps[0].packets[0];
    delete scene.steps[0].packets;
    expect(getStepPackets(scene.steps[0])).toHaveLength(1);

    const valid = makeValidScene();
    expect(getStepPackets(valid.steps[0])).toHaveLength(2);
    expect(getStepPackets(valid.steps[3])).toHaveLength(1);
  });

  it("schema rejects raw unknown keys so stray drawing data is not silently accepted", () => {
    const scene = makeValidScene() as unknown as Record<string, unknown>;
    scene.svg = "<svg onload=alert(1)>";
    expect(sceneSchema.safeParse(scene).success).toBe(false);
    expect(validateSceneSemantics(makeValidScene())).toEqual([]);
  });
});
