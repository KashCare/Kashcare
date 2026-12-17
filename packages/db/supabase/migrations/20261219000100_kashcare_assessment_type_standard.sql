-- Assessment library, part 1 of 2: a type for built-in scales beyond PHQ-9 and GAD-7.
--
-- Approved 2026-12-17. Postgres can't remove an enum value, so this is
-- permanent. It sits in its own migration because a new enum value can't be
-- used in the transaction that adds it.

alter type kashcare.assessment_type add value if not exists 'standard';
