import { db, type OCStudioDB } from '@/lib/db'
import {
  buildProjectionSnapshot,
  type EncyclopediaProjectionRows,
  type EncyclopediaProjectionSnapshot,
} from './projections'

/**
 * Reads every projection table once in one read-only transaction. Deleted entry rows are retained
 * in the internal batch so relation projection can distinguish a deleted target from a missing one.
 */
export async function loadProjectionRows(
  database: OCStudioDB = db,
): Promise<EncyclopediaProjectionRows> {
  return database.transaction(
    'r',
    [
      database.encyclopediaDefinitions,
      database.fieldDefinitions,
      database.relationDefinitions,
      database.entries,
      database.entryRelations,
    ],
    async () => {
      const [
        definitions,
        fieldDefinitions,
        relationDefinitions,
        entries,
        entryRelations,
      ] = await Promise.all([
        database.encyclopediaDefinitions.toArray(),
        database.fieldDefinitions.toArray(),
        database.relationDefinitions.toArray(),
        database.entries.toArray(),
        database.entryRelations.toArray(),
      ])

      return {
        definitions,
        fieldDefinitions,
        relationDefinitions,
        entries,
        entryRelations,
      }
    },
  )
}

/** Loads and compiles the shared read-only encyclopedia projection with no per-row queries. */
export async function loadProjectionSnapshot(
  database: OCStudioDB = db,
): Promise<EncyclopediaProjectionSnapshot> {
  return buildProjectionSnapshot(await loadProjectionRows(database))
}
