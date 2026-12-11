-- KashCare Phase 1, migration 5 of 5: built-in assessment scales.
--
-- PHQ-9 and GAD-7 are free to use without permission. Severity bands are the
-- published scoring bands; KashCare records them and does not interpret them.
-- Fixed ids keep this re-runnable and let the app refer to them.

insert into kashcare.assessments (id, tenant_id, type, code, name, version, items, scoring)
values
(
  '00000000-0000-4000-8000-000000000009', null, 'phq9', 'phq9',
  'Patient Health Questionnaire-9', 1,
  '[
    {"id": "q1", "text": "Little interest or pleasure in doing things"},
    {"id": "q2", "text": "Feeling down, depressed, or hopeless"},
    {"id": "q3", "text": "Trouble falling or staying asleep, or sleeping too much"},
    {"id": "q4", "text": "Feeling tired or having little energy"},
    {"id": "q5", "text": "Poor appetite or overeating"},
    {"id": "q6", "text": "Feeling bad about yourself — or that you are a failure or have let yourself or your family down"},
    {"id": "q7", "text": "Trouble concentrating on things, such as reading the newspaper or watching television"},
    {"id": "q8", "text": "Moving or speaking so slowly that other people could have noticed? Or the opposite — being so fidgety or restless that you have been moving around a lot more than usual"},
    {"id": "q9", "text": "Thoughts that you would be better off dead or of hurting yourself in some way"}
  ]'::jsonb,
  '{
    "min": 0, "max": 3,
    "stem": "Over the last 2 weeks, how often have you been bothered by any of the following problems?",
    "options": [
      {"value": 0, "label": "Not at all"},
      {"value": 1, "label": "Several days"},
      {"value": 2, "label": "More than half the days"},
      {"value": 3, "label": "Nearly every day"}
    ],
    "bands": [
      {"min": 0,  "max": 4,  "label": "Minimal"},
      {"min": 5,  "max": 9,  "label": "Mild"},
      {"min": 10, "max": 14, "label": "Moderate"},
      {"min": 15, "max": 19, "label": "Moderately severe"},
      {"min": 20, "max": 27, "label": "Severe"}
    ]
  }'::jsonb
),
(
  '00000000-0000-4000-8000-000000000007', null, 'gad7', 'gad7',
  'Generalized Anxiety Disorder-7', 1,
  '[
    {"id": "q1", "text": "Feeling nervous, anxious, or on edge"},
    {"id": "q2", "text": "Not being able to stop or control worrying"},
    {"id": "q3", "text": "Worrying too much about different things"},
    {"id": "q4", "text": "Trouble relaxing"},
    {"id": "q5", "text": "Being so restless that it is hard to sit still"},
    {"id": "q6", "text": "Becoming easily annoyed or irritable"},
    {"id": "q7", "text": "Feeling afraid, as if something awful might happen"}
  ]'::jsonb,
  '{
    "min": 0, "max": 3,
    "stem": "Over the last 2 weeks, how often have you been bothered by the following problems?",
    "options": [
      {"value": 0, "label": "Not at all"},
      {"value": 1, "label": "Several days"},
      {"value": 2, "label": "More than half the days"},
      {"value": 3, "label": "Nearly every day"}
    ],
    "bands": [
      {"min": 0,  "max": 4,  "label": "Minimal"},
      {"min": 5,  "max": 9,  "label": "Mild"},
      {"min": 10, "max": 14, "label": "Moderate"},
      {"min": 15, "max": 21, "label": "Severe"}
    ]
  }'::jsonb
)
on conflict (id) do nothing;
