import { eq } from 'drizzle-orm';
import { db } from './index.ts';
import { users } from './schema.ts';

export type DbUser = typeof users.$inferSelect;

export async function getOrCreateUser(
  uid: string,
  email: string,
  displayName?: string,
): Promise<DbUser> {
  try {
    const cleanName = (displayName ?? '').trim().slice(0, 120);
    const [existing] = await db.select().from(users).where(eq(users.uid, uid)).limit(1);

    if (existing) {
      if (existing.email !== email || (cleanName && !existing.displayName)) {
        const [updated] = await db
          .update(users)
          .set({
            email,
            displayName: existing.displayName || cleanName,
            updatedAt: new Date(),
          })
          .where(eq(users.id, existing.id))
          .returning();
        return updated;
      }
      return existing;
    }

    const result = await db
      .insert(users)
      .values({
        uid,
        email,
        displayName: cleanName || email.split('@')[0] || 'Friend',
      })
      .onConflictDoUpdate({
        target: users.uid,
        set: {
          email,
          updatedAt: new Date(),
        },
      })
      .returning();

    return result[0];
  } catch (error) {
    console.error('Database user upsert failed:', error);
    throw new Error('Unable to load your account right now. Please try again.', { cause: error });
  }
}

export async function updateUserPreferences(
  userId: number,
  data: { displayName?: string; defaultTimezone?: string },
): Promise<DbUser> {
  try {
    const patch: Partial<typeof users.$inferInsert> = {
      updatedAt: new Date(),
    };
    if (data.displayName !== undefined) {
      patch.displayName = data.displayName.trim().slice(0, 120);
    }
    if (data.defaultTimezone !== undefined) {
      patch.defaultTimezone = data.defaultTimezone;
    }

    const [updated] = await db.update(users).set(patch).where(eq(users.id, userId)).returning();
    if (!updated) {
      throw new Error('Account not found.');
    }
    return updated;
  } catch (error) {
    console.error('Database user preference update failed:', error);
    throw new Error('Unable to save preferences right now.', { cause: error });
  }
}
