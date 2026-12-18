const db = require("../db/db");

const ALLOWED_STATUSES = [
  "Open",
  "In Progress",
  "Resolved",
  "Closed",
  "Rejected",
];

const ALLOWED_PRIORITIES = ["Low", "Medium", "High", "Critical"];

function normalizeDateOrNull(value) {
  if (!value) return null;
  const trimmed = String(value).trim();
  return trimmed === "" ? null : trimmed;
}

function normalizeNumberOrNull(value) {
  if (value === undefined || value === null || value === "") return null;
  const num = Number(value);
  return Number.isFinite(num) ? num : null;
}

function generateTicketRef() {
  const randomPart = Math.floor(100000 + Math.random() * 900000);
  return `TKT-${randomPart}`;
}

async function safeInsertTicketLog(dbPool, ticketId, action, performedBy) {
  try {
    await dbPool.query(
      `INSERT INTO ticket_logs (ticket_id, action, performed_by)
       VALUES ($1, $2, $3)`,
      [ticketId, action, performedBy || null],
    );
  } catch (_) {
    // Ignore if ticket_logs table/columns differ in this environment
  }
}

exports.createTicket = async (req, res, next) => {
  const client = await db.getClient();
  try {
    const body = req.body || {};

    const customerName = (
      body.customer_name ||
      body.name ||
      req.user?.name ||
      ""
    ).trim();
    const customerEmail = (
      body.customer_email ||
      body.email ||
      req.user?.email ||
      ""
    )
      .trim()
      .toLowerCase();
    const customerPhone = (body.customer_phone || body.phone || "").trim();

    const title = (
      body.title ||
      (body.product_name
        ? `${body.product_name} - ${body.issue_category || "Support"}`
        : "")
    ).trim();
    const description = (body.description || "").trim();

    if (!title || !description) {
      return res
        .status(400)
        .json({ error: "Title and description are required." });
    }

    const priority = ALLOWED_PRIORITIES.includes(body.priority)
      ? body.priority
      : "Medium";

    const ticketRef = (body.ticket_ref || generateTicketRef()).trim();

    const productName = (body.product_name || "").trim() || null;
    const productCategory =
      (body.product_category || body.category || "").trim() || null;
    const productBrand = (body.product_brand || "").trim() || null;
    const productModel = (body.product_model || "").trim() || null;
    const serialNumber = (body.serial_number || "").trim() || null;
    const purchaseDate = normalizeDateOrNull(body.purchase_date);
    const purchasePrice = normalizeNumberOrNull(body.purchase_price);
    const purchaseSource = (body.purchase_source || "").trim() || null;
    const storeOrWebsite = (body.store_or_website || "").trim() || null;
    const warrantyStatus = (body.warranty_status || "").trim() || null;
    const warrantyExpiry = normalizeDateOrNull(body.warranty_expiry);
    const invoiceUrl = (body.invoice_url || "").trim() || null;
    const issueCategory = (body.issue_category || "").trim() || null;
    const problemStartDate = normalizeDateOrNull(body.problem_start_date);
    const problemImageUrl = (body.problem_image_url || "").trim() || null;

    await client.query("BEGIN");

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
        status,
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
        'Open', $11, $12, $13, $14, $15, $16, $17, $18, $19,
        $20, $21, $22, $23, $24, $25
      )
      RETURNING *;
    `;

    const values = [
      ticketRef,
      customerName || null,
      customerEmail || null,
      customerPhone || null,
      customerName || null,
      customerEmail || null,
      customerPhone || null,
      title,
      description,
      priority,
      productName,
      productCategory,
      productBrand,
      productModel,
      serialNumber,
      purchaseDate,
      purchasePrice,
      purchaseSource,
      storeOrWebsite,
      warrantyStatus,
      warrantyExpiry,
      invoiceUrl,
      issueCategory,
      problemStartDate,
      problemImageUrl,
    ];

    const { rows } = await client.query(insertQuery, values);
    const createdTicket = rows[0];

    await client.query("COMMIT");

    // Log hamesha COMMIT ke baad aur db pool se:
    await safeInsertTicketLog(
      db,
      createdTicket.id,
      `Ticket created (${createdTicket.ticket_ref})`,
      req.user?.id,
    );

    return res.status(201).json({ ticket: createdTicket, data: createdTicket });
  } catch (error) {
    try {
      await client.query("ROLLBACK");
    } catch (_) {
      // Ignore rollback errors
    }
    return next(error);
  } finally {
    client.release();
  }
};

exports.getTickets = async (req, res, next) => {
  try {
    const { status, priority, search, email } = req.query;

    let query = `
      SELECT
        t.*,
        COALESCE(t.customer_name, t.name) AS customer_name,
        COALESCE(t.customer_email, t.email) AS customer_email,
        COALESCE(t.customer_phone, t.phone) AS customer_phone
      FROM tickets t
      WHERE 1=1
    `;
    const params = [];

    if (req.user?.role === "customer") {
      const userEmail = (req.user.email || "").trim().toLowerCase();
      if (userEmail) {
        params.push(userEmail);
        query += ` AND LOWER(COALESCE(t.customer_email, t.email, '')) = $${params.length}`;
      }
    } else if (email) {
      params.push(String(email).trim().toLowerCase());
      query += ` AND LOWER(COALESCE(t.customer_email, t.email, '')) = $${params.length}`;
    }

    if (status && status !== "All" && status !== "All Statuses") {
      params.push(String(status).trim());
      query += ` AND LOWER(COALESCE(t.status, '')) = LOWER($${params.length})`;
    }

    if (priority && priority !== "All") {
      params.push(String(priority).trim());
      query += ` AND LOWER(COALESCE(t.priority, '')) = LOWER($${params.length})`;
    }

    if (search && String(search).trim()) {
      params.push(`%${String(search).trim()}%`);
      const p = `$${params.length}`;
      query += ` AND (
        COALESCE(t.ticket_ref, '') ILIKE ${p}
        OR COALESCE(t.title, '') ILIKE ${p}
        OR COALESCE(t.product_name, '') ILIKE ${p}
        OR COALESCE(t.serial_number, '') ILIKE ${p}
        OR COALESCE(t.customer_name, t.name, '') ILIKE ${p}
        OR COALESCE(t.customer_email, t.email, '') ILIKE ${p}
      )`;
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
        COALESCE(t.customer_name, t.name) AS customer_name,
        COALESCE(t.customer_email, t.email) AS customer_email,
        COALESCE(t.customer_phone, t.phone) AS customer_phone,
        NULL::text AS staff_name
       FROM tickets t
       WHERE t.id = $1`,
      [ticketId],
    );

    const ticket = ticketRes.rows[0];
    if (!ticket) {
      return res.status(404).json({ error: "Ticket not found." });
    }

    const ticketEmail = (ticket.customer_email || ticket.email || "")
      .trim()
      .toLowerCase();
    const userEmail = (req.user?.email || "").trim().toLowerCase();

    if (
      req.user?.role === "customer" &&
      userEmail &&
      ticketEmail !== userEmail
    ) {
      return res.status(403).json({ error: "Access denied to this ticket." });
    }

    let logs = [];
    try {
      const logsRes = await db.query(
        `SELECT l.id, l.action, l.created_at, u.name AS performed_by_name, u.role AS performed_by_role
         FROM ticket_logs l
         LEFT JOIN users u ON l.performed_by = u.id
         WHERE l.ticket_id = $1
         ORDER BY l.created_at ASC, l.id ASC`,
        [ticketId],
      );
      logs = logsRes.rows;
    } catch (_) {
      logs = [];
    }

    return res.json({ ticket, logs });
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

    const body = req.body || {};

    const nextStatus =
      body.status && ALLOWED_STATUSES.includes(body.status)
        ? body.status
        : existing.status;

    const nextPriority =
      body.priority && ALLOWED_PRIORITIES.includes(body.priority)
        ? body.priority
        : existing.priority;

    const nextAdminRemarks =
      body.admin_remarks !== undefined
        ? body.admin_remarks
        : existing.admin_remarks;

    const nextResolutionDescription =
      body.resolution_description !== undefined
        ? body.resolution_description
        : existing.resolution_description;

    const nextWarrantyStatus =
      body.warranty_status !== undefined
        ? body.warranty_status
        : existing.warranty_status;

    const updateRes = await client.query(
      `UPDATE tickets
       SET
         status = $1,
         priority = $2,
         admin_remarks = $3,
         resolution_description = $4,
         warranty_status = $5
       WHERE id = $6
       RETURNING *`,
      [
        nextStatus,
        nextPriority,
        nextAdminRemarks,
        nextResolutionDescription,
        nextWarrantyStatus,
        ticketId,
      ],
    );

    const updatedTicket = updateRes.rows[0];

    await client.query("COMMIT");

    // Log hamesha COMMIT ke baad aur db pool se:
    await safeInsertTicketLog(
      db,
      ticketId,
      `Updated status to ${updatedTicket.status}`,
      req.user?.id,
    );

    return res.json({ ticket: updatedTicket, data: updatedTicket });
  } catch (error) {
    try {
      await client.query("ROLLBACK");
    } catch (_) {
      // Ignore rollback errors
    }
    return next(error);
  } finally {
    client.release();
  }
};

exports.deleteTicket = async (req, res, next) => {
  try {
    const ticketId = Number(req.params.id);
    if (!Number.isInteger(ticketId) || ticketId <= 0) {
      return res.status(400).json({ error: "Invalid ticket ID." });
    }

    const result = await db.query(
      "DELETE FROM tickets WHERE id = $1 RETURNING id",
      [ticketId],
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: "Ticket not found." });
    }

    return res.json({ message: "Ticket deleted.", id: ticketId });
  } catch (error) {
    return next(error);
  }
};
