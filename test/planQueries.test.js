import assert from 'node:assert/strict'
import test from 'node:test'
import { addCurrentVideoAvailability } from '../src/services/planQueries.js'

test('adds current video availability to exercises in assigned plan snapshots', async () => {
  const plan = {
    id: 'assignment-1',
    days: [{
      title: 'Dia A',
      exercises: [
        { id: 'exercise-with-video', name: 'Agachamento', hasVideo: false },
        { id: 'exercise-without-video', name: 'Remada', hasVideo: true },
        { id: 'exercise-missing-from-database', name: 'Prancha', hasVideo: true },
      ],
    }],
  }
  const client = {
    query: async (_sql, [exerciseIds]) => {
      assert.deepEqual(exerciseIds, [
        'exercise-with-video',
        'exercise-without-video',
        'exercise-missing-from-database',
      ])
      return {
        rows: [
          { id: 'exercise-with-video', hasVideo: true },
          { id: 'exercise-without-video', hasVideo: false },
        ],
      }
    },
  }

  const [updatedPlan] = await addCurrentVideoAvailability(client, [plan])

  assert.deepEqual(
    updatedPlan.days[0].exercises.map(({ hasVideo }) => hasVideo),
    [true, false, false],
  )
  assert.equal(plan.days[0].exercises[0].hasVideo, false)
})

test('does not query the database when plans contain no exercises', async () => {
  const client = {
    query: async () => {
      assert.fail('Unexpected database query')
    },
  }
  const plans = [{ id: 'empty-plan', days: [{ title: 'Dia A', exercises: [] }] }]

  assert.equal(await addCurrentVideoAvailability(client, plans), plans)
})
