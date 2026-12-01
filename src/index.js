import { createServer } from 'node:http'
import { app } from './app.js'
import { env } from './config/env.js'
import { pool } from './db.js'
import { ensureProfilePhotoDirectory } from './services/profilePhotoStorage.js'
import { attachRealtimeServer } from './services/realtimeServer.js'
import { ensureVideoDirectories } from './services/videoStorage.js'

try {
  await ensureVideoDirectories()
  await ensureProfilePhotoDirectory()
  await pool.query('SELECT 1')
  const server = createServer(app)
  attachRealtimeServer(server)
  server.listen(env.port, () => {
    console.log(`API de treinos disponível na porta ${env.port}.`)
  })
} catch (error) {
  console.error('Não foi possível iniciar a API. Verifique o PostgreSQL e o armazenamento de mídia.', error)
  process.exitCode = 1
  await pool.end()
}
