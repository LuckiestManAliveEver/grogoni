/** Metadata only. These records neither start training nor authorize model deployment. */
export type ShopIntelligenceFoundationData =
  | {
      type: "READINESS";
      taskVersionId: string;
      mode: "INITIAL" | "RETRAINING";
      verifiedExamples: number;
      readinessPercent: number | null;
    }
  | {
      type: "TRAINING_JOB";
      taskVersionId: string;
      datasetVersionId: string;
      provider: string;
      providerRunId: string | null;
      status: "CREATED" | "QUEUED" | "RUNNING" | "COMPLETED" | "FAILED" | "CANCELLED";
    }
  | {
      type: "LEARNING_CURVE";
      taskVersionId: string;
      evaluationRunId: string;
      verifiedExamples: number;
      metric: string;
      value: number;
    }
  | { type: "TEACHER_ASSIGNMENT"; modelId: string; provider: string; source: "DEFAULT" | "OWNER" }
  | {
      type: "MODEL_DEPLOYMENT";
      artifactId: string;
      runtimeBindingId: string;
      state: "CANDIDATE" | "SHADOW" | "CANARY" | "ACTIVE" | "ROLLED_BACK" | "RETIRED";
    }
  | {
      type: "MODEL_HEALTH";
      deploymentId: string;
      evaluationRunId: string;
      sampleCount: number;
      status: "HEALTHY" | "DEGRADED" | "UNKNOWN";
    }
  | {
      type: "MAINTENANCE";
      deploymentId: string;
      kind: "REVIEW" | "RETRAIN" | "ROLLBACK";
      status: "REQUESTED" | "COMPLETED" | "FAILED";
      reasonCode: string;
    };

export interface ShopIntelligenceFoundationRecord {
  id: string;
  businessId: string;
  createdByUserId: string;
  createdAt: string;
  data: ShopIntelligenceFoundationData;
}
