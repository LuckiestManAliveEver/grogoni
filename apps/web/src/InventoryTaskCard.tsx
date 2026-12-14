import { useEffect, useRef, useState } from "react";
import { Check, Pause, Play, RefreshCw, X } from "lucide-react";
import type { BusinessExecutionTaskView } from "@grogoni/shared-types";
import { fetchFreshJson, postJson } from "./api-helpers";
import { getUserFacingErrorMessage } from "./user-facing-error";
import "./inventory-task-card.css";
import { useScreenWakeLock } from "./wake-lock/screen-wake-lock";

const labels: Record<BusinessExecutionTaskView["status"], string> = {
  CREATED: "Queued",
  READY: "Ready",
  RUNNING: "Preparing",
  AWAITING_APPROVAL: "Awaiting approval",
  VERIFYING: "Checking drafts",
  COMPLETED: "Drafts verified",
  FAILED: "Failed",
  SUSPENDED: "Paused",
  CANCELLED: "Cancelled",
  EXPIRED: "Expired",
  INCOMPLETE: "Incomplete"
};
/** Business Records tasks (the agent creates shop records, the owner approves each step). */
const recordsLabels: Partial<Record<BusinessExecutionTaskView["status"], string>> = {
  RUNNING: "Working",
  VERIFYING: "Checking records",
  COMPLETED: "Records added"
};
const recordsEnvironmentName = "Business Records";
const terminal = new Set(["COMPLETED", "FAILED", "CANCELLED", "EXPIRED"]);
const stepLabels: Record<string, string> = {
  NOT_STARTED: "Not started",
  RUNNING: "Running",
  AWAITING_APPROVAL: "Awaiting approval",
  VERIFYING: "Execution recorded",
  FAILED: "Failed",
  INCONCLUSIVE: "Needs reconciliation"
};
const money = (minor: number, currency: string) =>
  new Intl.NumberFormat("en-KE", { style: "currency", currency }).format(minor / 100);

const activeTaskStatuses: ReadonlySet<BusinessExecutionTaskView["status"]> = new Set([
  "CREATED",
  "READY",
  "RUNNING",
  "AWAITING_APPROVAL",
  "VERIFYING"
]);

export default function InventoryTaskCard({
  businessId,
  taskId
}: {
  businessId: string;
  taskId: string;
}) {
  const path = `/businesses/${encodeURIComponent(businessId)}/runtime/tasks/${encodeURIComponent(taskId)}`;
  const [task, setTask] = useState<BusinessExecutionTaskView | null>(null);
  const [pending, setPending] = useState(true);
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);
  const generation = useRef(0);
  // An agent task still in progress keeps the screen awake while its card is on screen. Approval is
  // still asked for and authenticated as before; this only stops the display timing out.
  useScreenWakeLock("agent-task", task !== null && activeTaskStatuses.has(task.status));

  useEffect(() => {
    const request = ++generation.current;
    setPending(true);
    setError("");
    void fetchFreshJson<BusinessExecutionTaskView>(`${path}/view`)
      .then((value) => {
        if (generation.current !== request) return;
        if (value.taskId !== taskId || value.businessId !== businessId)
          throw new Error("Task scope mismatch.");
        setTask(value);
      })
      .catch((cause) => {
        if (generation.current !== request) return;
        setTask(null);
        setError(getUserFacingErrorMessage(cause));
      })
      .finally(() => {
        if (generation.current === request) setPending(false);
      });
    return () => {
      ++generation.current;
    };
  }, [path, taskId, businessId, reload]);

  const records = task?.environmentName === recordsEnvironmentName;

  async function control(
    command: "SUSPEND" | "RESUME" | "CANCEL",
    before?: () => Promise<unknown>
  ) {
    if (!task || pending) return;
    if (
      command === "CANCEL" &&
      before === undefined &&
      !window.confirm(
        records
          ? "Cancel this task? Records already added stay; the rest are not added."
          : "Cancel this task? Existing drafts will remain unsubmitted."
      )
    )
      return;
    const request = ++generation.current;
    setPending(true);
    setError("");
    try {
      await before?.();
      const value = await postJson<BusinessExecutionTaskView>(`${path}/control`, {
        command,
        revision: task.revision
      });
      if (generation.current !== request) return;
      if (value.taskId !== taskId || value.businessId !== businessId)
        throw new Error("Task scope mismatch.");
      setTask(value);
    } catch (cause) {
      if (generation.current !== request) return;
      setTask(null);
      setError(getUserFacingErrorMessage(cause));
    } finally {
      if (generation.current === request) setPending(false);
    }
  }

  const approval = task?.pendingApproval ?? null;
  const businessPath = `/businesses/${encodeURIComponent(businessId)}`;
  function approve() {
    if (!approval) return;
    // The owner's confirmation of this exact step, then the task moves on to the next one.
    void control("RESUME", () =>
      postJson(`${businessPath}/runtime/turns`, {
        runtimeSessionId: approval.runtimeSessionId,
        conversationId: approval.conversationId,
        confirmationToken: approval.confirmationToken,
        message: "Approve"
      })
    );
  }
  function reject() {
    if (!approval || !window.confirm("Reject this step and stop the task?")) return;
    void control("CANCEL", () =>
      postJson(`${businessPath}/runtime/approvals/reject`, {
        runtimeSessionId: approval.runtimeSessionId,
        conversationId: approval.conversationId,
        confirmationToken: approval.confirmationToken
      })
    );
  }

  return (
    <section
      className="inventory-task-card"
      aria-label={records ? "Business records task" : "Inventory replenishment task"}
      aria-busy={pending}
    >
      <header>
        <h3>{records ? "Business records" : "Inventory replenishment"}</h3>
        <button
          type="button"
          className="inventory-task-icon"
          title="Refresh task"
          aria-label="Refresh task"
          disabled={pending}
          onClick={() => setReload((value) => value + 1)}
        >
          <RefreshCw size={18} />
        </button>
      </header>
      {error && <p role="alert">{error}</p>}
      {!task && pending && <p role="status">Loading task...</p>}
      {task && (
        <>
          <p role="status" className="inventory-task-state">
            {(records ? recordsLabels[task.status] : undefined) ?? labels[task.status]}
          </p>
          <p className="inventory-task-objective">{task.objective}</p>
          <dl className="inventory-task-facts">
            {!records && (
              <>
                <div>
                  <dt>Budget</dt>
                  <dd>
                    {task.budgetMinor === null
                      ? "Not specified"
                      : money(task.budgetMinor, task.currency ?? "KES")}
                  </dd>
                </div>
                <div>
                  <dt>Stock horizon</dt>
                  <dd>
                    {task.horizonDays === null ? "Not specified" : `${task.horizonDays} days`}
                  </dd>
                </div>
              </>
            )}
            <div>
              <dt>Verification</dt>
              <dd>
                {
                  {
                    PASSED: "Passed",
                    FAILED: "Failed",
                    INCONCLUSIVE: "Inconclusive",
                    NOT_VERIFIED: "Not verified"
                  }[task.verificationStatus]
                }
              </dd>
            </div>
          </dl>
          {task.steps.length > 0 && (
            <details className="inventory-task-steps">
              <summary>Execution steps</summary>
              <ol>
                {task.steps.map((step) => (
                  <li key={step.id}>
                    <span>{step.label}</span>
                    <strong>{stepLabels[step.status] ?? "Unknown"}</strong>
                  </li>
                ))}
              </ol>
            </details>
          )}
          {task.reason && <p>{task.reason}</p>}
          {approval && (
            <div
              className="inventory-task-approval"
              role="group"
              aria-label="Step awaiting approval"
            >
              <p>
                <strong>{approval.label}</strong>
                <span>{approval.detail}</span>
              </p>
              <div>
                <button type="button" disabled={pending} onClick={approve}>
                  <Check size={16} />
                  Approve
                </button>
                <button type="button" disabled={pending} onClick={reject}>
                  <X size={16} />
                  Reject
                </button>
              </div>
            </div>
          )}
          {task.issues.length > 0 && (
            <ul className="inventory-task-issues">
              {task.issues.map((issue, index) => (
                <li key={index}>
                  {issue.productName && <strong>{issue.productName}: </strong>}
                  {issue.message}
                </li>
              ))}
            </ul>
          )}
          {task.orders.length > 0 && (
            <div className="inventory-task-orders">
              <h4>Purchase drafts</h4>
              <p>
                Not submitted. Supplier submission requires separate approval and is not connected.
              </p>
              {task.orders.map((order) => (
                <details key={order.id} open>
                  <summary>
                    <span>{order.supplierName}</span>
                    <strong>{money(order.totalMinor, order.currency)}</strong>
                  </summary>
                  <ul>
                    {order.items.map((item, index) => (
                      <li key={index}>
                        <span>
                          {item.productName}
                          <small>
                            {new Intl.NumberFormat("en-KE", { maximumFractionDigits: 3 }).format(
                              item.quantityMilli / 1000
                            )}{" "}
                            {item.unit}
                          </small>
                        </span>
                        <span>{money(item.totalMinor, order.currency)}</span>
                      </li>
                    ))}
                  </ul>
                </details>
              ))}
            </div>
          )}
          {task.evaluation && (
            <p className="inventory-task-outcome">
              {task.evaluation.outcomeStatus === "PENDING"
                ? "Business outcome pending. Stockout reduction and forecast accuracy are not yet measured."
                : task.evaluation.outcomeStatus === "FAILED"
                  ? "Outcome evaluation failed."
                  : task.evaluation.outcomeStatus === "INCONCLUSIVE"
                    ? "Outcome evaluation inconclusive."
                    : "Execution outcome verified."}
            </p>
          )}
          {!terminal.has(task.status) && (
            <footer>
              {task.status === "SUSPENDED" || task.status === "INCOMPLETE" ? (
                <button type="button" disabled={pending} onClick={() => void control("RESUME")}>
                  <Play size={16} />
                  Resume
                </button>
              ) : (
                <button type="button" disabled={pending} onClick={() => void control("SUSPEND")}>
                  <Pause size={16} />
                  Pause
                </button>
              )}
              <button type="button" disabled={pending} onClick={() => void control("CANCEL")}>
                <X size={16} />
                Cancel task
              </button>
            </footer>
          )}
        </>
      )}
    </section>
  );
}
