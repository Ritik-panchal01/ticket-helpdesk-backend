const db = require("../db/db");

const VALID_STATUSES = ["Open", "In Progress", "Resolved", "Closed"];
const VALID_WARRANTY_STATUSES = [
  "In Warranty",
  "Out of Warranty",
  "Extended Warranty",
  "Unknown",
];

const pickNextStaff = async (client) => {
  const trackerRes = await client.query(
    "SELECT last_staff_id FROM ticket_assignment_tracker WHERE id = 1 FOR UPDATE",
  );
  const lastStaffId = trackerRes.rows[0]?.last_staff_id;

  const staffRes = await client.query(
    "SELECT id FROM users WHERE role = 'staff' AND is_available = TRUE ORDER BY id ASC",
  );
  const activeStaff = staffRes.rows;

  if (activeStaff.length === 0) return null;

  let nextStaff = null;
  if (!lastStaffId) {
    nextStaff = activeStaff[0];
  } else {
    nextStaff = activeStaff.find((s) => s.id > lastStaffId) || activeStaff[0];
  }

  await client.query(
    "UPDATE ticket_assignment_tracker SET last_staff_id = $1 WHERE id = 1",
    [nextStaff.id],
  );

  return nextStaff.id;
};

const buildTicketRef = async (client) => {
  const now = new Date();
  const yyyymmdd = [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, "0"),
    String(now.getDate()).padStart(2, "0"),
  ].join("");

  for (let attempt = 0; attempt < 5; attempt += 1) {
    const rand = Math.floor(1000 + Math.random() * 9000);
    const candidate = `TKT-${yyyymmdd}-${rand}`;
    const exists = await client.query(
      "SELECT 1 FROM tickets WHERE ticket_ref = $1",
      [candidate],
    );
    if (exists.rows.length === 0) {
      return candidate;
    }
  }

  return `TKT-${yyyymmdd}-${Date.now().toString().slice(-4)}`;
};

const cleanNullable = (value) => {
  if (value === undefined || value === null) return null;
  const trimmed = String(value).trim();
  return trimmed === "" ? null : trimmed;
};

const cleanNumeric = (value) => {
  if (value === undefined || value === null || String(value).trim() === "") {
    return null;
  }
  const num = Number(value);
  return Number.isFinite(num) ? num : null;
};

exports.createTicket = async (req, res, next) => {
  const client = await db.getClient();
  try {
    await client.query("BEGIN");

    const {
      title,
      description,
      priority,
      category,
      customer_name,
      customer_email,
      customer_phone,
      phone,
      product_name,
      product_category,
      product_brand,
      product_model,
      serial_number,
      purchase_date,
      purchase_price,
      purchase_source,
      store_or_website,
      warranty_status,
      warranty_expiry,
      invoice_url,
      issue_category,
      problem_start_date,
      problem_image_url,
    } = req.body;

    if (!title || !description) {
      await client.query("ROLLBACK");
      return res
        .status(400)
        .json({ error: "Ticket title and description are required." });
    }

    const userId = req.user.id;
    const userRes = await client.query(
      "SELECT id, name, email FROM users WHERE id = $1",
      [userId],
    );
    const authUser = userRes.rows[0] || {};

    const resolvedCustomerName =
      cleanNullable(customer_name) ||
      cleanNullable(authUser.name) ||
      "Customer";
    const resolvedCustomerEmail =
      cleanNullable(customer_email) || cleanNullable(authUser.email) || null;
    const resolvedCustomerPhone =
      cleanNullable(customer_phone) || cleanNullable(phone) || null;

    const normalizedWarranty = VALID_WARRANTY_STATUSES.includes(warranty_status)
      ? warranty_status
      : "Unknown";

    const ticketRef = await buildTicketRef(client);
    const assignedStaffId = await pickNextStaff(client);

    const insertQuery = `
      INSERT INTO tickets (
        ticket_ref,
        name,
        email,
        phone,
        customer_name,
        customer_email,
        customer_phone,
        title,
        description,
        priority,
        category,
        status,
        created_by,
        assigned_to,
        product_name,
        product_category,
        product_brand,
        product_model,
        serial_number,
        purchase_date,
        purchase_price,
        purchase_source,
        store_or_website,
        warranty_status,
        warranty_expiry,
        invoice_url,
        issue_category,
        problem_start_date,
        problem_image_url
      )
      VALUES (
        $1, $2, $3, $4, $5, $6, $7, $8, $9, $10,
        $11, 'Open', $12, $13, $14, $15, $16, $17, $18, $19,
        $20, $21, $22, $23, $24, $25, $26, $27, $28
      )
      RETURNING *;
    `;

    const values = [
      ticketRef,
      resolvedCustomerName,
      resolvedCustomerEmail,
      resolvedCustomerPhone,
      resolvedCustomerName,
      resolvedCustomerEmail,
      resolvedCustomerPhone,
      String(title).trim(),
      String(description).trim(),
      cleanNullable(priority) || "Medium",
      cleanNullable(category) || cleanNullable(product_category) || "General",
      userId,
      assignedStaffId,
      cleanNullable(product_name),
      cleanNullable(product_category),
      cleanNullable(product_brand),
      cleanNullable(product_model),
      cleanNullable(serial_number),
      cleanNullable(purchase_date),
      cleanNumeric(purchase_price),
      cleanNullable(purchase_source),
      cleanNullable(store_or_website),
      normalizedWarranty,
      cleanNullable(warranty_expiry),
      cleanNullable(invoice_url),
      cleanNullable(issue_category),
      cleanNullable(problem_start_date),
      cleanNullable(problem_image_url),
    ];

    const result = await client.query(insertQuery, values);
    const ticket = result.rows[0];

    await client.query(
      "INSERT INTO ticket_logs (ticket_id, action, performed_by) VALUES ($1, $2, $3)",
      [
        ticket.id,
        `Ticket ${ticket.ticket_ref} created and assigned to staff ID: ${
          assignedStaffId || "Unassigned"
        }`,
        userId,
      ],
    );

    await client.query("COMMIT");
    return res.status(201).json({ success: true, ticket });
  } catch (error) {
    await client.query("ROLLBACK");
    return next(error);
  } finally {
    client.release();
  }
};

exports.getTickets = async (req, res, next) => {
  try {
    const { role, id } = req.user;
    let query = `
      SELECT
        t.*,
        COALESCE(t.customer_name, t.name, u.name) AS customer_name,
        COALESCE(t.customer_email, t.email, u.email) AS customer_email,
        COALESCE(t.customer_phone, t.phone) AS customer_phone,
        s.name AS staff_name
      FROM tickets t
      LEFT JOIN users u ON t.created_by = u.id
      LEFT JOIN users s ON t.assigned_to = s.id
    `;
    const params = [];

    if (role === "customer") {
      query += " WHERE t.created_by = $1";
      params.push(id);
    }

    query += " ORDER BY t.created_at DESC NULLS LAST, t.id DESC";

    const { rows } = await db.query(query, params);
    return res.json(rows);
  } catch (error) {
    return next(error);
  }
};

exports.getTicketById = async (req, res, next) => {
  try {
    const ticketId = Number(req.params.id);
    if (!Number.isInteger(ticketId) || ticketId <= 0) {
      return res.status(400).json({ error: "Invalid ticket ID." });
    }

    const ticketRes = await db.query(
      `SELECT
        t.*,
        COALESCE(t.customer_name, t.name, u.name) AS customer_name,
        COALESCE(t.customer_email, t.email, u.email) AS customer_email,
        COALESCE(t.customer_phone, t.phone) AS customer_phone,
        s.name AS staff_name
       FROM tickets t
       LEFT JOIN users u ON t.created_by = u.id
       LEFT JOIN users s ON t.assigned_to = s.id
       WHERE t.id = $1`,
      [ticketId],
    );

    const ticket = ticketRes.rows[0];
    if (!ticket) {
      return res.status(404).json({ error: "Ticket not found." });
    }

    if (req.user.role === "customer" && ticket.created_by !== req.user.id) {
      return res.status(403).json({ error: "Access denied to this ticket." });
    }

    const logsRes = await db.query(
      `SELECT l.id, l.action, l.created_at, u.name AS performed_by_name, u.role AS performed_by_role
       FROM ticket_logs l
       LEFT JOIN users u ON l.performed_by = u.id
       WHERE l.ticket_id = $1
       ORDER BY l.created_at ASC, l.id ASC`,
      [ticketId],
    );

    return res.json({ ticket, logs: logsRes.rows });
  } catch (error) {
    return next(error);
  }
};

exports.updateTicket = async (req, res, next) => {
  const client = await db.getClient();
  try {
    const ticketId = Number(req.params.id);
    if (!Number.isInteger(ticketId) || ticketId <= 0) {
      return res.status(400).json({ error: "Invalid ticket ID." });
    }

    await client.query("BEGIN");

    const existingRes = await client.query(
      "SELECT * FROM tickets WHERE id = $1",
      [ticketId],
    );
    const existing = existingRes.rows[0];

    if (!existing) {
      await client.query("ROLLBACK");
      return res.status(404).json({ error: "Ticket not found." });
    }

    const {
      status,
      priority,
      assigned_to,
      admin_remarks,
      resolution_description,
    } = req.body;

    const nextStatus =
      status !== undefined ? String(status).trim() : existing.status || "Open";
    if (!VALID_STATUSES.includes(nextStatus)) {
      await client.query("ROLLBACK");
      return res.status(400).json({
        error: `Invalid status. Allowed values: ${VALID_STATUSES.join(", ")}`,
      });
    }

    const nextPriority =
      priority !== undefined && String(priority).trim() !== ""
        ? String(priority).trim()
        : existing.priority || "Medium";

    const nextAssignedTo =
      assigned_to !== undefined
        ? assigned_to === null || assigned_to === ""
          ? null
          : Number(assigned_to)
        : existing.assigned_to;

    const nextAdminRemarks =
      admin_remarks !== undefined
        ? cleanNullable(admin_remarks)
        : existing.admin_remarks;

    const nextResolutionDescription =
      resolution_description !== undefined
        ? cleanNullable(resolution_description)
        : existing.resolution_description;

    const shouldSetResolvedAt =
      nextStatus === "Resolved" || nextStatus === "Closed";
    const nextResolvedAt = shouldSetResolvedAt
      ? existing.resolved_at || new Date().toISOString()
      : null;

    const updateRes = await client.query(
      `UPDATE tickets
       SET status = $1,
           priority = $2,
           assigned_to = $3,
           admin_remarks = $4,
           resolution_description = $5,
           resolved_at = $6,
           updated_at = NOW()
       WHERE id = $7
       RETURNING *`,
      [
        nextStatus,
        nextPriority,
        nextAssignedTo,
        nextAdminRemarks,
        nextResolutionDescription,
        nextResolvedAt,
        ticketId,
      ],
    );

    const updatedTicket = updateRes.rows[0];

    await client.query(
      "INSERT INTO ticket_logs (ticket_id, action, performed_by) VALUES ($1, $2, $3)",
      [
        ticketId,
        `Status set to ${nextStatus}${
          nextAdminRemarks ? ` | Remarks: ${nextAdminRemarks}` : ""
        }`,
        req.user.id,
      ],
    );

    await client.query("COMMIT");
    return res.json({ success: true, ticket: updatedTicket });
  } catch (error) {
    await client.query("ROLLBACK");
    return next(error);
  } finally {
    client.release();
  }
};
