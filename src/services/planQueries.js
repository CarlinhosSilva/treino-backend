export async function getPlanSnapshot(client, planId) {
  const planResult = await client.query(
    'SELECT id, title, description FROM training_plans WHERE id = $1',
    [planId],
  )
  const plan = planResult.rows[0]
  if (!plan) return null

  const daysResult = await client.query(
    'SELECT id, title FROM plan_days WHERE plan_id = $1 ORDER BY position',
    [planId],
  )
  const days = await Promise.all(daysResult.rows.map(async (day) => {
    const exercisesResult = await client.query(
      `SELECT e.id, e.library_exercise_id AS "libraryExerciseId",
              COALESCE(el.name, e.name) AS name,
              e.sets, e.repetitions, e.rest_seconds AS "restSeconds",
              COALESCE(el.instructions, e.instructions) AS instructions,
              COALESCE(el.video_path, e.video_path) IS NOT NULL AS "hasVideo"
       FROM exercises e
       LEFT JOIN exercise_library el ON el.id = e.library_exercise_id
       WHERE e.plan_day_id = $1
       ORDER BY e.position`,
      [day.id],
    )
    return { ...day, exercises: exercisesResult.rows }
  }))

  return { ...plan, days }
}

export async function addCurrentVideoAvailability(client, plans) {
  const exerciseIds = [...new Set(plans.flatMap((plan) =>
    plan.days.flatMap((day) => day.exercises.map((exercise) => exercise.id)),
  ))]
  if (!exerciseIds.length) return plans

  const result = await client.query(
    `SELECT e.id, COALESCE(el.video_path, e.video_path) IS NOT NULL AS "hasVideo"
     FROM exercises e
     LEFT JOIN exercise_library el ON el.id = e.library_exercise_id
     WHERE e.id = ANY($1::uuid[])`,
    [exerciseIds],
  )
  const availability = new Map(result.rows.map((row) => [row.id, row.hasVideo]))

  return plans.map((plan) => ({
    ...plan,
    days: plan.days.map((day) => ({
      ...day,
      exercises: day.exercises.map((exercise) => ({
        ...exercise,
        hasVideo: availability.get(exercise.id) || false,
      })),
    })),
  }))
}
