import type { Pool } from "pg";

export interface TenantsRepository {
  ensureTenant(tenantId: string, name?: string): Promise<void>;
}

export class PgTenantsRepository implements TenantsRepository {
  constructor(private readonly pool: Pool) {}

  async ensureTenant(tenantId: string, name?: string): Promise<void> {
    await this.pool.query(
      `INSERT INTO tenants (id, name)
       VALUES ($1, $2)
       ON CONFLICT (id) DO NOTHING`,
      [tenantId, name ?? tenantId]
    );
  }
}
