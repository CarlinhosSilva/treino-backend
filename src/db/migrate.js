import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { pool } from '../db.js'

const schemaPath = new URL('./schema.sql', import.meta.url)

try {
  const schema = await readFile(fileURLToPath(schemaPath), 'utf8')
  await pool.query(schema)
  console.log('Banco de dados atualizado.')
} catch (error) {
  console.error('Falha ao atualizar o banco de dados:', error)
  process.exitCode = 1
} finally {
  await pool.end()
}
