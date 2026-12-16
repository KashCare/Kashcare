"use client";

import { Badge, Card, EmptyState, Progress, type BadgeTone } from "../ui";
import { addGoalAction, createPlanAction, updateGoalAction, updatePlanAction } from "@/app/clients/[id]/episodes/[episodeId]/plan-actions";
import { formatDate, indiaDate, plural } from "@/app/lib/format";
import { GOAL_STATUS_LABELS, type EpisodePageData, type GoalStatus, type TreatmentGoal } from "@/app/lib/practice-types";
import { ActionDialog } from "./action-dialog";
import { SelectField, TextAreaField, TextField } from "./form-controls";

const GOAL_TONE: Record<GoalStatus, BadgeTone> = { active: "info", achieved: "success", revised: "neutral", discontinued: "neutral" };

function GoalFields({ errors, goal }: { errors: Record<string, string>; goal?: TreatmentGoal }) {
  return (
    <>
      <TextAreaField label="Goal" name="description" rows={2} defaultValue={goal?.description} error={errors.description} maxLength={500} required hint="Specific and observable, e.g. “Sleep 6+ hours on most nights”." />
      <TextAreaField label="Interventions" name="interventions" defaultValue={goal?.interventions ?? ""} error={errors.interventions} maxLength={2000} optional hint="How you'll work towards it." />
      <TextField label="Target date" name="targetDate" type="date" defaultValue={goal?.targetDate ?? ""} error={errors.targetDate} optional />
    </>
  );
}

export function PlanTab({ data }: { data: EpisodePageData }) {
  const plan = data.plan;
  const hidden = { clientId: data.episode.clientId, episodeId: data.episode.id };
  const canWrite = data.practice.roles.includes("clinician") && data.episode.status !== "closed";
  const today = indiaDate();

  if (!plan || plan.status === "archived") {
    return (
      <div className="ka-stack">
        <Card padded={false}>
          <EmptyState
            icon="target"
            title={plan ? "The previous plan is archived" : "No treatment plan yet"}
            description={canWrite ? "Set goals with your client and track progress against them. Notes can be linked to the goals they address." : undefined}
            action={
              canWrite ? (
                <ActionDialog label="Start a plan" title="Start a treatment plan" description="Add the first goal now. You can add more afterwards." action={createPlanAction} hidden={hidden} submitLabel="Start plan" variant="primary" icon="plus" buttonSize="md" size="lg">
                  {(errors) => (
                    <>
                      <TextField label="Review date" name="reviewDate" type="date" min={today} error={errors.reviewDate} optional hint="When you plan to review progress with the client." />
                      <GoalFields errors={errors} />
                    </>
                  )}
                </ActionDialog>
              ) : null
            }
          />
        </Card>
        {plan && <GoalsCard data={data} canWrite={false} />}
      </div>
    );
  }

  const reviewDue = plan.reviewDate !== null && plan.reviewDate <= today;
  return (
    <div className="ka-stack">
      <Card
        title="Treatment plan"
        description={`Started ${formatDate(plan.createdAt)} · last changed ${formatDate(plan.updatedAt)}`}
        action={
          canWrite ? (
            <span className="ka-button-row">
              <ActionDialog label="Review date" title="Set the review date" action={updatePlanAction} hidden={{ ...hidden, planId: plan.id, action: "review" }} submitLabel="Save" icon="calendar">
                {(errors) => <TextField label="Review date" name="reviewDate" type="date" defaultValue={plan.reviewDate ?? ""} error={errors.reviewDate} optional />}
              </ActionDialog>
              <ActionDialog
                label="Archive plan"
                title="Archive this plan?"
                description="The plan and its goals stay on record, read-only. You can then start a new plan."
                action={updatePlanAction}
                hidden={{ ...hidden, planId: plan.id, action: "archive" }}
                submitLabel="Archive plan"
                variant="ghost"
                danger
              >
                {(errors) => <TextAreaField label="Reason" name="reason" error={errors.reason} maxLength={500} required hint="Kept in the audit trail." />}
              </ActionDialog>
            </span>
          ) : null
        }
        padded
      >
        <dl className="ka-details">
          <div>
            <dt>Review</dt>
            <dd>
              {plan.reviewDate ? formatDate(plan.reviewDate) : <span className="ka-muted">Not set</span>}{" "}
              {reviewDue && <Badge tone="warning">Due</Badge>}
            </dd>
          </div>
          <div>
            <dt>Goals</dt>
            <dd>
              {plan.goals.filter((g) => g.status === "active").length} active · {plan.goals.filter((g) => g.status === "achieved").length} achieved
            </dd>
          </div>
        </dl>
      </Card>
      <GoalsCard data={data} canWrite={canWrite} />
    </div>
  );
}

function GoalsCard({ data, canWrite }: { data: EpisodePageData; canWrite: boolean }) {
  const plan = data.plan!;
  const hidden = { clientId: data.episode.clientId, episodeId: data.episode.id };
  return (
    <Card
      title={plan.status === "archived" ? "Goals in the archived plan" : "Goals"}
      action={
        canWrite ? (
          <ActionDialog label="Add goal" title="Add a goal" action={addGoalAction} hidden={{ ...hidden, planId: plan.id }} submitLabel="Add goal" icon="plus">
            {(errors) => <GoalFields errors={errors} />}
          </ActionDialog>
        ) : null
      }
      padded={false}
    >
      {plan.goals.length === 0 ? (
        <EmptyState icon="target" title="No goals yet" />
      ) : (
        <ul className="ka-list">
          {plan.goals.map((goal) => (
            <li key={goal.id} className="ka-goal">
              <div className="ka-goal__head">
                <strong>{goal.description}</strong>
                <Badge tone={GOAL_TONE[goal.status]}>{GOAL_STATUS_LABELS[goal.status]}</Badge>
              </div>
              {goal.interventions && <p className="ka-prose ka-goal__text">{goal.interventions}</p>}
              <div className="ka-goal__progress">
                <Progress value={goal.progress} label={`Progress on “${goal.description}”`} tone={goal.status === "achieved" ? "success" : "primary"} />
                <span className="ka-num">{goal.progress}%</span>
              </div>
              <div className="ka-goal__foot">
                <span className="ka-row-sub">
                  {goal.targetDate ? `Target ${formatDate(goal.targetDate)} · ` : ""}
                  {goal.linkedNotes ? `Addressed in ${plural(goal.linkedNotes, "signed note")}` : "Not linked to a note yet"}
                </span>
                {canWrite && (
                  <ActionDialog label="Update" title="Update goal" action={updateGoalAction} hidden={{ ...hidden, goalId: goal.id }} submitLabel="Save goal" icon="edit" variant="ghost" size="lg">
                    {(errors) => (
                      <>
                        <GoalFields errors={errors} goal={goal} />
                        <div className="ka-form-grid">
                          <SelectField label="Status" name="status" defaultValue={goal.status} error={errors.status}>
                            {(Object.keys(GOAL_STATUS_LABELS) as GoalStatus[]).map((status) => (
                              <option key={status} value={status}>
                                {GOAL_STATUS_LABELS[status]}
                              </option>
                            ))}
                          </SelectField>
                          <TextField label="Progress (%)" name="progress" type="number" inputMode="numeric" min={0} max={100} step={5} defaultValue={goal.progress} error={errors.progress} />
                        </div>
                      </>
                    )}
                  </ActionDialog>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
