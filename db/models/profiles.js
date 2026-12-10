import { getOne, insert, update } from "../helpers.js";

const TABLE = "user_profiles";

export const Profiles = {
  getByUser(user_id) {
    return getOne(TABLE, { user_id });
  },

  /** Create the row if missing, then apply `data`. Returns the stored row. */
  async save(user_id, data) {
    const payload = { ...data, updated_at: new Date().toISOString() };
    const existing = await getOne(TABLE, { user_id });
    if (!existing) return insert(TABLE, { user_id, ...payload });
    const rows = await update(TABLE, payload, { user_id });
    return rows[0] ?? existing;
  },
};
