const express = require("express");
const db = require("../db/db");
const { verifyToken, authorizeRoles } = require("../middleware/auth");

const router = express.Router();

router.use(verifyToken, authorizeRoles("admin", "staff"));

router.get("/overview", async (req, res, next) => {
  try {
    const [summaryRes, byPriorityRes, byCategoryRes, byWarrantyRes] =
      await Promise.all([
        db.query(`
          SELECT
            COUNT(*)::INT AS total_tickets,
            COUNT(*) FILTER (WHERE COALESCE(status, 'Open') = 'Open')::INT AS open_tickets,
            COUNT(*) FILTER (WHERE status = 'In Progress')::INT AS in_progress_tickets,
            COUNT(*) FILTER (WHERE status = 'Resolved')::INT AS resolved_tickets,
            COUNT(*) FILTER (WHERE status = 'Closed')::INT AS closed_tickets,
            ROUND(
              AVG(EXTRACT(EPOCH FROM (resolved_at - created_at)) / 3600.0)
              FILTER (WHERE resolved_at IS NOT NULL AND created_at IS NOT NULL)::NUMERIC,
              1
            ) AS avg_resolution_hours
          FROM tickets
        `),
        db.query(`
          SELECT COALESCE(priority, 'Medium') AS priority, COUNT(*)::INT AS count
          FROM tickets
          GROUP BY COALESCE(priority, 'Medium')
          ORDER BY count DESC
        `),
        db.query(`
          SELECT COALESCE(NULLIF(TRIM(product_category), ''), NULLIF(TRIM(category), ''), 'General') AS category,
                 COUNT(*)::INT AS count
          FROM tickets
          GROUP BY 1
          ORDER BY count DESC
        `),
        db.query(`
          SELECT COALESCE(NULLIF(TRIM(warranty_status), ''), 'Unknown') AS warranty_status,
                 COUNT(*)::INT AS count
          FROM tickets
          GROUP BY 1
          ORDER BY count DESC
        `),
      ]);

    const customersRes = await db.query(
      "SELECT COUNT(*)::INT AS total_customers FROM users WHERE role = 'customer'",
    );

    return res.json({
      summary: {
        ...summaryRes.rows[0],
        total_customers: customersRes.rows[0]?.total_customers || 0,
      },
      by_priority: byPriorityRes.rows,
      by_category: byCategoryRes.rows,
      by_warranty_status: byWarrantyRes.rows,
    });
  } catch (error) {
    return next(error);
  }
});

module.exports = router;
