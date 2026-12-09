"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Icon, type IconName } from "./icons";
import WorkspaceShell from "../workspace/workspace-shell";
import { Badge, Button, Card, Dialog, Field, PageHeader, toast } from "../ui";
import { DEMO_TODAY, clientById, formatDate, sampleClients } from "../../lib/demo-data";
import { demoActions } from "../../lib/demo-store";
import { addDays, useAssignments } from "../../lib/practice";

type Activity = {
  id: string;
  title: string;
  category: string;
  duration: string;
  format: string;
  description: string;
  prompt: string;
  icon: IconName;
  tone: "brand" | "green" | "violet" | "pink";
};

export const activities: Activity[] = [
  {
    id: "five-senses",
    title: "Grounding with the five senses",
    category: "Grounding",
    duration: "5 min",
    format: "Guided exercise",
    description: "A brief sensory check-in to help orient attention to the present moment.",
    prompt: "Invite the client to notice what they can see, hear, feel, smell, and taste at their own pace.",
    icon: "shield",
    tone: "brand",
  },
  {
    id: "breathing-pause",
    title: "Mindful breathing pause",
    category: "Mindfulness",
    duration: "3 min",
    format: "Guided practice",
    description: "A short pause to notice the breath without needing to change it.",
    prompt: "Offer a comfortable posture and let the client choose whether to focus on the breath or another anchor.",
    icon: "clock",
    tone: "violet",
  },
  {
    id: "mood-check-in",
    title: "Mood and needs check-in",
    category: "Emotional awareness",
    duration: "5 min",
    format: "Reflection",
    description: "A simple prompt to name an emotion and consider what support might help.",
    prompt: "Ask what the feeling is like, what it may be communicating, and what the client needs right now.",
    icon: "notes",
    tone: "pink",
  },
  {
    id: "values-compass",
    title: "Values compass",
    category: "Reflection",
    duration: "10 min",
    format: "Reflection worksheet",
    description: "Explore what matters to the client and where they want to direct their attention.",
    prompt: "Choose one important life area and identify a small action that feels personally meaningful.",
    icon: "spark",
    tone: "brand",
  },
  {
    id: "coping-plan",
    title: "My coping plan",
    category: "Coping skills",
    duration: "10 min",
    format: "Planning prompt",
    description: "Gather helpful strategies, people, and reminders in one easy-to-review plan.",
    prompt: "Build the plan collaboratively and keep each step practical, specific, and chosen by the client.",
    icon: "check",
    tone: "green",
  },
  {
    id: "small-steps",
    title: "Plan one small step",
    category: "Behavioural activation",
    duration: "8 min",
    format: "Action planning",
    description: "Turn a broad intention into one manageable action for the coming days.",
    prompt: "Choose a step that feels achievable, decide when it might happen, and discuss what could get in the way.",
    icon: "arrow",
    tone: "green",
  },
];

const categories = ["All", ...new Set(activities.map((activity) => activity.category))];

export default function ActivityLibrary() {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("All");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const assignments = useAssignments();
  const [assigning, setAssigning] = useState<Activity | null>(null);
  const [assignClient, setAssignClient] = useState(sampleClients[0].id);
  const [assignDue, setAssignDue] = useState(addDays(DEMO_TODAY, 7));
  const [assignSaving, setAssignSaving] = useState(false);
  const previewTriggerRef = useRef<HTMLButtonElement>(null);

  const filteredActivities = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();
    return activities.filter((activity) => {
      const matchesCategory = category === "All" || activity.category === category;
      const searchableText = `${activity.title} ${activity.category} ${activity.description}`.toLowerCase();
      return matchesCategory && (!normalizedQuery || searchableText.includes(normalizedQuery));
    });
  }, [category, query]);

  const selectedActivity = activities.find((activity) => activity.id === selectedId);
  const closePreview = useCallback(() => {
    setSelectedId(null);
    if (previewTriggerRef.current?.isConnected) {
      previewTriggerRef.current.focus();
    } else {
      searchInputRef.current?.focus();
    }
  }, []);

  useEffect(() => {
    if (!selectedActivity) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") closePreview();
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [closePreview, selectedActivity]);

  return (
    <WorkspaceShell active="activities">
      <div className="ka-container">
        <PageHeader
          eyebrow="Clinical tools"
          title="Worksheets & activities"
          description="Guided exercises and worksheets to use in session or assign as post-session homework."
          actions={
            <label className="ka-search">
              <Icon name="search" />
              <input
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search activities"
                aria-label="Search activities"
                ref={searchInputRef}
              />
            </label>
          }
        />
        <div className="ease-activity-library__content ka-activities">
          <div className="ease-activity-library__filters" role="group" aria-label="Filter by activity type">
            {categories.map((item) => (
              <button
                type="button"
                key={item}
                aria-pressed={category === item}
                className={category === item ? "is-active" : undefined}
                onClick={() => setCategory(item)}
              >
                {item}
              </button>
            ))}
          </div>

          <p className="ease-activity-library__results" aria-live="polite">
            {filteredActivities.length} {filteredActivities.length === 1 ? "activity" : "activities"}
          </p>

          <div className={`ease-activity-library__workspace${selectedActivity ? " has-preview" : ""}`}>
            <section
              className="ease-activity-library__cards"
              aria-label={`${filteredActivities.length} ${filteredActivities.length === 1 ? "activity" : "activities"}`}
            >
              {filteredActivities.length > 0 ? filteredActivities.map((activity) => (
                <article className="ease-activity-card" key={activity.id}>
                  <div className={`ease-activity-card__icon is-${activity.tone}`}><Icon name={activity.icon} /></div>
                  <div className="ease-activity-card__body">
                    <span>{activity.category}</span>
                    <h2>{activity.title}</h2>
                    <p>{activity.description}</p>
                  </div>
                  <div className="ease-activity-card__meta">
                    <span><Icon name="clock" />{activity.duration}</span>
                    <span>{activity.format}</span>
                  </div>
                  <button
                    type="button"
                    aria-label={`Preview ${activity.title}`}
                    aria-pressed={selectedId === activity.id}
                    ref={selectedId === activity.id ? previewTriggerRef : undefined}
                    onClick={() => setSelectedId(activity.id)}
                  >
                    {selectedId === activity.id ? "Previewing" : "Preview activity"}
                  </button>
                </article>
              )) : (
                <div className="ease-activity-library__empty">
                  <Icon name="search" />
                  <h2>No activities found</h2>
                  <p>Try a different search or activity type.</p>
                </div>
              )}
            </section>

            {selectedActivity && (
              <aside className="ease-activity-preview" aria-labelledby="activity-preview-title" aria-live="polite">
                <div className="ease-activity-preview__top">
                  <span>{selectedActivity.category}</span>
                  <button type="button" onClick={closePreview} aria-label="Close activity preview">×</button>
                </div>
                <div className={`ease-activity-card__icon is-${selectedActivity.tone}`}><Icon name={selectedActivity.icon} /></div>
                <h2 id="activity-preview-title">{selectedActivity.title}</h2>
                <p>{selectedActivity.description}</p>
                <div className="ease-activity-preview__details">
                  <span>{selectedActivity.duration}</span>
                  <span>{selectedActivity.format}</span>
                </div>
                <div className="ease-activity-preview__prompt">
                  <strong>Facilitation prompt</strong>
                  <p>{selectedActivity.prompt}</p>
                </div>
                <Button variant="primary" icon="mail" block onClick={() => setAssigning(selectedActivity)}>
                  Assign to a client
                </Button>
                <p className="ease-activity-preview__note">
                  Sample resource. Adapt activities to the client and use your professional judgement.
                </p>
              </aside>
            )}
          </div>
        </div>

        <Card
          title="Assigned to clients"
          description="Post-session activities and their status."
          action={<Badge tone="primary">{assignments.filter((item) => item.status === "assigned").length} open</Badge>}
        >
          <ul className="ka-list">
            {assignments.slice(0, 6).map((item) => {
              const client = clientById(item.clientId);
              return (
                <li key={item.id} className="ka-list-row">
                  <span className="ka-avatar2 ka-avatar2--neutral ka-avatar2--sm" aria-hidden="true">{client?.initials}</span>
                  <span>
                    <span className="ka-row-title">{item.title}</span>
                    <span className="ka-row-sub">{client?.name} · due {formatDate(item.dueOn)}</span>
                  </span>
                  <Badge tone={item.status === "completed" ? "success" : item.dueOn < DEMO_TODAY ? "warning" : "neutral"} dot>
                    {item.status === "completed" ? "Completed" : item.dueOn < DEMO_TODAY ? "Overdue" : "Assigned"}
                  </Badge>
                </li>
              );
            })}
          </ul>
        </Card>
      </div>

      <Dialog
        open={assigning !== null}
        onClose={() => !assignSaving && setAssigning(null)}
        title="Assign activity"
        description={assigning ? `${assigning.title} · ${assigning.duration}` : undefined}
        footer={
          <>
            <Button variant="ghost" onClick={() => setAssigning(null)} disabled={assignSaving}>Cancel</Button>
            <Button variant="primary" type="submit" form="assign-form" loading={assignSaving}>
              {assignSaving ? "Assigning…" : "Assign"}
            </Button>
          </>
        }
      >
        <form
          id="assign-form"
          className="ka-form-grid"
          onSubmit={(event) => {
            event.preventDefault();
            if (!assigning) return;
            setAssignSaving(true);
            window.setTimeout(() => {
              demoActions.assignWorksheet({ clientId: assignClient, activityId: assigning.id, title: assigning.title, assignedOn: DEMO_TODAY, dueOn: assignDue, status: "assigned" });
              setAssignSaving(false);
              setAssigning(null);
              toast(`Assigned to ${clientById(assignClient)?.name}`);
            }, 450);
          }}
        >
          <Field label="Client">
            <select value={assignClient} onChange={(event) => setAssignClient(event.target.value)}>
              {sampleClients.map((client) => <option key={client.id} value={client.id}>{client.name}</option>)}
            </select>
          </Field>
          <Field label="Complete by">
            <input type="date" min={DEMO_TODAY} value={assignDue} onChange={(event) => setAssignDue(event.target.value)} />
          </Field>
          <p className="ka-muted ka-small is-wide">The client gets a link on WhatsApp. Responses appear on their profile.</p>
        </form>
      </Dialog>
    </WorkspaceShell>
  );
}
