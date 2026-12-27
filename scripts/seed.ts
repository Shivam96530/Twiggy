import "dotenv/config";
import { sql } from "drizzle-orm";
import { db, pool } from "../src/db";
import { dishes, restaurants } from "../src/db/schema";
import { ensureSeeded } from "../src/lib/catalog";
async function main() {
  await ensureSeeded();
  const [restaurantCount] = await db.select({ count: sql<number>`count(*)::int` }).from(restaurants);
  const [dishCount] = await db.select({ count: sql<number>`count(*)::int` }).from(dishes);
  console.log(`Seeded ${restaurantCount.count} restaurants and ${dishCount.count} dishes. Original dataset IDs preserved.`);
  await pool.end();
}
main().catch(async error => { console.error(error); await pool.end(); process.exitCode = 1; });
