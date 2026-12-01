CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name VARCHAR(120) NOT NULL,
  email VARCHAR(255) NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role VARCHAR(16) NOT NULL CHECK (role IN ('teacher', 'student')),
  invite_code VARCHAR(32) UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT teacher_invite_code_by_role CHECK (
    (role = 'teacher' AND invite_code IS NOT NULL)
    OR (role = 'student' AND invite_code IS NULL)
  )
);

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS age INTEGER,
  ADD COLUMN IF NOT EXISTS weight NUMERIC(5,2),
  ADD COLUMN IF NOT EXISTS height NUMERIC(5,2),
  ADD COLUMN IF NOT EXISTS profile_photo_path TEXT;

CREATE TABLE IF NOT EXISTS teacher_students (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  teacher_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  student_id UUID NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT teacher_student_pair_unique UNIQUE (teacher_id, student_id),
  CONSTRAINT teacher_cannot_link_to_self CHECK (teacher_id <> student_id)
);

ALTER TABLE teacher_students
  ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT TRUE;

CREATE INDEX IF NOT EXISTS idx_teacher_students_teacher
  ON teacher_students(teacher_id);

CREATE TABLE IF NOT EXISTS training_plans (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  teacher_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title VARCHAR(120) NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS plan_days (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  plan_id UUID NOT NULL REFERENCES training_plans(id) ON DELETE CASCADE,
  title VARCHAR(80) NOT NULL,
  position INTEGER NOT NULL CHECK (position >= 0),
  CONSTRAINT plan_day_position_unique UNIQUE (plan_id, position)
);

CREATE TABLE IF NOT EXISTS exercise_library (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  teacher_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name VARCHAR(120) NOT NULL,
  instructions TEXT NOT NULL DEFAULT '',
  video_path TEXT,
  video_mime VARCHAR(100),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_exercise_library_teacher
  ON exercise_library(teacher_id, created_at DESC);

CREATE TABLE IF NOT EXISTS exercises (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  plan_day_id UUID NOT NULL REFERENCES plan_days(id) ON DELETE CASCADE,
  library_exercise_id UUID REFERENCES exercise_library(id) ON DELETE RESTRICT,
  name VARCHAR(120) NOT NULL,
  sets INTEGER NOT NULL CHECK (sets > 0),
  repetitions VARCHAR(40) NOT NULL,
  rest_seconds INTEGER CHECK (rest_seconds >= 0),
  instructions TEXT NOT NULL DEFAULT '',
  position INTEGER NOT NULL CHECK (position >= 0),
  CONSTRAINT exercise_position_unique UNIQUE (plan_day_id, position)
);

ALTER TABLE exercises
  ADD COLUMN IF NOT EXISTS library_exercise_id UUID REFERENCES exercise_library(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS video_path TEXT,
  ADD COLUMN IF NOT EXISTS video_mime VARCHAR(100);

CREATE TABLE IF NOT EXISTS plan_assignments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  plan_id UUID NOT NULL REFERENCES training_plans(id) ON DELETE CASCADE,
  teacher_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  student_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  plan_snapshot JSONB NOT NULL,
  assigned_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT plan_assignment_unique UNIQUE (plan_id, student_id)
);

CREATE INDEX IF NOT EXISTS idx_plan_assignments_student
  ON plan_assignments(student_id, assigned_at DESC);

CREATE TABLE IF NOT EXISTS exercise_discussions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  assignment_id UUID NOT NULL REFERENCES plan_assignments(id) ON DELETE CASCADE,
  exercise_id UUID NOT NULL REFERENCES exercises(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT exercise_discussion_unique UNIQUE (assignment_id, exercise_id)
);

CREATE TABLE IF NOT EXISTS discussion_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  discussion_id UUID NOT NULL REFERENCES exercise_discussions(id) ON DELETE CASCADE,
  sender_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  message TEXT NOT NULL CHECK (char_length(btrim(message)) BETWEEN 1 AND 2000),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE discussion_messages
  ADD COLUMN IF NOT EXISTS read_at TIMESTAMPTZ DEFAULT NOW();

ALTER TABLE discussion_messages
  ALTER COLUMN read_at DROP DEFAULT;

CREATE INDEX IF NOT EXISTS idx_discussion_messages_discussion
  ON discussion_messages(discussion_id, created_at);
