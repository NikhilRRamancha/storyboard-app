import { sql } from 'drizzle-orm'
import type { getDatabase } from './db.js'

type Database = ReturnType<typeof getDatabase>
type Executor = Pick<Database, 'execute'>

// Ungroups any outfit in the scene that contains an item no character wears there anymore.
export async function pruneSceneOutfits(executor: Executor, sceneId: string) {
  await executor.execute(sql`
    DELETE FROM wardrobe_outfits o
    WHERE o.scene_id = ${sceneId}
      AND EXISTS (
        SELECT 1 FROM wardrobe_outfit_items oi
        WHERE oi.outfit_id = o.id
          AND NOT EXISTS (
            SELECT 1 FROM scene_wardrobe sw
            WHERE sw.scene_id = o.scene_id AND sw.wardrobe_id = oi.wardrobe_id
          )
      )
  `)
}
