import { afterAll, describe, expect, it } from "vitest";
import { pool } from "../helpers/db";

afterAll(() => pool.end());

describe("database", () => {
  it("connects and has btree_gist", async () => {
    const { rows } = await pool.query(
      "select extname from pg_extension where extname='btree_gist'",
    );
    expect(rows).toHaveLength(1);
  });
});
