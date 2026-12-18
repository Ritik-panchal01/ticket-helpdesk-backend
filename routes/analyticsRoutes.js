const express = require("express");
const db = require("../db/db");
const { verifyToken } = require("../middleware/auth");

const router = express.Router();

router.get("/overview", verifyToken, async (req, res, next) => {
  try {
    const [
      totalsRes,
      byStatusRes,
      byPriorityRes,
      byIssueCategoryRes,
      byProductCategoryRes,
      recentRes,
    ] = await Promise.all([
      db.query(`
        SELECT
          COUNT(*)::int AS total_tickets,
          COUNT(*) FILTER (WHERE LOWER(COALESCE(status, '')) = 'open')::int AS open_tickets,
          COUNT(*) FILTER (WHERE LOWER(COALESCE(status, '')) = 'in progress')::int AS in_progress_tickets,
          COUNT(*) FILTER (WHERE LOWER(COALESCE(status, '')) = 'resolved')::int AS resolved_tickets,
          COUNT(*) FILTER (WHERE LOWER(COALESCE(status, '')) = 'closed')::int AS closed_tickets,
          COUNT(*) FILTER (WHERE LOWER(COALESCE(status, '')) = 'rejected')::int AS rejected_tickets,
          COUNT(*) FILTER (WHERE created_at >= NOW() - INTERVAL '7 days')::int AS tickets_last_7_days,
          COUNT(*) FILTER (WHERE created_at >= NOW() - INTERVAL '30 days')::int AS tickets_last_30_days,
          COALESCE(SUM(purchase_price), 0)::numeric AS total_purchase_value
        FROM tickets
      `),
      db.query(`
        SELECT COALESCE(status, 'Open') AS status, COUNT(*)::int AS count
        FROM tickets
        GROUP BY COALESCE(status, 'Open')
        ORDER BY count DESC
      `),
      db.query(`
        SELECT COALESCE(priority, 'Medium') AS priority, COUNT(*)::int AS count
        FROM tickets
        GROUP BY COALESCE(priority, 'Medium')
        ORDER BY count DESC
      `),
      db.query(`
        SELECT COALESCE(issue_category, 'General') AS issue_category, COUNT(*)::int AS count
        FROM tickets
        GROUP BY COALESCE(issue_category, 'General')
        ORDER BY count DESC
      `),
      db.query(`
        SELECT COALESCE(product_category, 'Uncategorized') AS product_category, COUNT(*)::int AS count
        FROM tickets
        GROUP BY COALESCE(product_category, 'Uncategorized')
        ORDER BY count DESC
      `),
      db.query(`
        SELECT
          id,
          ticket_ref,
          title,
          status,
          priority,
          COALESCE(customer_name, name) AS customer_name,
          COALESCE(customer_email, email) AS customer_email,
          product_name,
          created_at
        FROM tickets
        ORDER BY created_at DESC NULLS LAST, id DESC
        LIMIT 10
      `),
    ]);

    const totals = totalsRes.rows[0] || {
      total_tickets: 0,
      open_tickets: 0,
      in_progress_tickets: 0,
      resolved_tickets: 0,
      closed_tickets: 0,
      rejected_tickets: 0,
      tickets_last_7_days: 0,
      tickets_last_30_days: 0,
      total_purchase_value: 0,
    };

    return res.json({
      totals,
      avg_resolution_hours: null,
      by_status: byStatusRes.rows,
      by_priority: byPriorityRes.rows,
      by_issue_category: byIssueCategoryRes.rows,
      by_product_category: byProductCategoryRes.rows,
      recent_tickets: recentRes.rows,
    });
  } catch (error) {
    return next(error);
  }
});

module.exports = router;
