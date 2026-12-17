import type { ClientDetailResponse, ClientListItem } from "@kashcare/shared";

import { notFound } from "../common/api-error.js";
import type { SqlClient } from "../db/database.js";

type ClientProfileRow = {
  id: string;
  client_code: string;
  display_name: string;
  status: ClientListItem["status"];
  clinician_name: string | null;
};

/**
 * Who a client is in this practice: only the fields the app shows. The
 * profile read is logged by the database; the client must belong to this
 * practice before it happens.
 */
export async function readClientSummary(sql: SqlClient, practiceId: string, clientId: string): Promise<ClientDetailResponse["client"]> {
  const inPractice = await sql.query("select 1 from kashcare.clients where id = $1 and tenant_id = $2", [clientId, practiceId]);
  if (inPractice.rows.length === 0) throw notFound("client_not_found", "That client wasn't found.");
  const { rows } = await sql.query<ClientProfileRow>(
    `select c.id, c.client_code, c.status::text as status,
            btrim(concat_ws(' ', coalesce(nullif(btrim(c.preferred_name), ''), c.first_name), c.last_name)) as display_name,
            p.full_name as clinician_name
       from kashcare.read_client_profile($1) c
       left join kashcare.profiles p on p.id = c.primary_clinician_id`,
    [clientId]
  );
  const client = rows[0];
  if (!client) throw notFound("client_not_found", "That client wasn't found.");
  return { id: client.id, code: client.client_code, name: client.display_name, status: client.status, clinicianName: client.clinician_name };
}
