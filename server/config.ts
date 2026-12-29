export interface Config {
  databaseUrl: string
  port: number
  publicUrl: URL | null
  trustProxy: boolean
  signupsOpen: boolean
  mapStyleUrl: string
  terrainTilesUrl: string
}

export function readConfig(env: NodeJS.ProcessEnv): Config {
  if (!env.DATABASE_URL) throw new Error('DATABASE_URL is not set')
  return {
    databaseUrl: env.DATABASE_URL,
    port: Number(env.PORT || 8080),
    publicUrl: env.PUBLIC_URL ? new URL(env.PUBLIC_URL) : null,
    trustProxy: env.TRUST_PROXY === 'true',
    signupsOpen: env.SIGNUPS_OPEN !== 'false',
    mapStyleUrl: env.MAP_STYLE_URL || 'https://tiles.openfreemap.org/styles/liberty',
    terrainTilesUrl:
      env.TERRAIN_TILES_URL || 'https://elevation-tiles-prod.s3.amazonaws.com/terrarium/{z}/{x}/{y}.png',
  }
}
