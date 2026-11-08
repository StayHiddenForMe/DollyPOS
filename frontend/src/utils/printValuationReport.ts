import { formatINR } from './formatters';

interface ValuationSummary {
  total_skus: number;
  total_stock_units: number;
  total_invested_valuation: number;
  total_potential_retail_value: number;
  total_unrealized_profit: number;
  overall_unrealized_margin_pct: number;
  dead_stock_count: number;
  dead_stock_trapped_valuation: number;
  damaged_units_count: number;
  damaged_inventory_loss_val: number;
}

interface SubcategoryValuation {
  subcategory_id: number;
  subcategory_name: string;
  sku_count: number;
  total_units: number;
  invested_valuation: number;
  potential_retail_value: number;
  unrealized_profit: number;
  unrealized_margin_pct: number;
}

interface CategoryValuation {
  category_id: number;
  category_name: string;
  sku_count: number;
  total_units: number;
  invested_valuation: number;
  potential_retail_value: number;
  unrealized_profit: number;
  unrealized_margin_pct: number;
  inventory_share_pct: number;
  subcategories: SubcategoryValuation[];
}

export interface ValuationData {
  summary: ValuationSummary;
  category_breakdown: CategoryValuation[];
}

export function printValuationReport(data: ValuationData): void {
  if (!data || !data.summary || !data.category_breakdown) {
    alert('Valuation data is still loading or incomplete.');
    return;
  }

  const printWindow = window.open('', '_blank');
  if (!printWindow) {
    alert('Please allow popups to download or print the valuation report.');
    return;
  }

  const now = new Date();
  const dateFormatted = now.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric'
  });
  const timeFormatted = now.toLocaleTimeString('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: true
  });

  const { summary, category_breakdown } = data;

  // Build table rows
  let rowsHtml = '';
  category_breakdown.forEach(cat => {
    // Main Category Header Row
    rowsHtml += `
      <tr class="cat-row">
        <td class="cat-name">
          <strong>${cat.category_name.toUpperCase()}</strong>
          ${cat.subcategories && cat.subcategories.length > 0 ? `<span class="sub-count">(${cat.subcategories.length} sub)</span>` : ''}
        </td>
        <td class="text-right"><strong>${cat.sku_count}</strong></td>
        <td class="text-right"><strong>${cat.total_units} pcs</strong></td>
        <td class="text-right font-indigo"><strong>${formatINR(cat.invested_valuation)}</strong></td>
        <td class="text-right"><strong>${formatINR(cat.potential_retail_value)}</strong></td>
        <td class="text-right font-green"><strong>${formatINR(cat.unrealized_profit)}</strong></td>
        <td class="text-right"><strong>${cat.unrealized_margin_pct}%</strong></td>
        <td class="text-right"><strong>${cat.inventory_share_pct}%</strong></td>
      </tr>
    `;

    // Indented Subcategories Rows
    if (cat.subcategories && cat.subcategories.length > 0) {
      cat.subcategories.forEach(sub => {
        rowsHtml += `
          <tr class="sub-row">
            <td class="sub-name">↳ ${sub.subcategory_name}</td>
            <td class="text-right">${sub.sku_count}</td>
            <td class="text-right">${sub.total_units} pcs</td>
            <td class="text-right">${formatINR(sub.invested_valuation)}</td>
            <td class="text-right">${formatINR(sub.potential_retail_value)}</td>
            <td class="text-right font-green">${formatINR(sub.unrealized_profit)}</td>
            <td class="text-right">${sub.unrealized_margin_pct}%</td>
            <td class="text-right text-muted">-</td>
          </tr>
        `;
      });
    }
  });

  const html = `
    <!DOCTYPE html>
    <html lang="en">
    <head>
      <meta charset="UTF-8">
      <title>Inventory_Asset_Valuation_${dateFormatted.replace(/\s+/g, '_')}</title>
      <style>
        @page {
          size: A4 portrait;
          margin: 10mm;
        }

        * {
          box-sizing: border-box;
          font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
        }

        body {
          margin: 0;
          padding: 12px;
          color: #1e293b;
          background: #ffffff;
          font-size: 11px;
          line-height: 1.35;
        }

        /* Top Action Bar (hidden on print) */
        .no-print {
          display: flex;
          align-items: center;
          justify-content: space-between;
          padding: 10px 16px;
          background: #f1f5f9;
          border: 1px solid #cbd5e1;
          border-radius: 8px;
          margin-bottom: 14px;
        }

        .btn {
          padding: 7px 14px;
          font-size: 12px;
          font-weight: 700;
          border-radius: 6px;
          cursor: pointer;
          border: none;
        }

        .btn-primary {
          background: #4f46e5;
          color: #ffffff;
        }
        .btn-primary:hover {
          background: #4338ca;
        }

        /* Store Header */
        .store-header {
          text-align: center;
          padding-bottom: 10px;
          border-bottom: 2px solid #0f172a;
          margin-bottom: 12px;
        }

        .store-title {
          font-size: 18px;
          font-weight: 900;
          letter-spacing: 0.5px;
          color: #0f172a;
          margin: 0;
          text-transform: uppercase;
        }

        .store-sub {
          font-size: 10px;
          color: #475569;
          margin-top: 2px;
        }

        .report-title {
          font-size: 13px;
          font-weight: 800;
          color: #4f46e5;
          margin-top: 4px;
          text-transform: uppercase;
          letter-spacing: 0.5px;
        }

        /* KPI Cards Grid */
        .kpi-grid {
          display: grid;
          grid-template-columns: repeat(6, 1fr);
          gap: 6px;
          margin-bottom: 12px;
        }

        .kpi-card {
          border: 1px solid #cbd5e1;
          border-radius: 6px;
          padding: 6px 8px;
          background: #f8fafc;
        }

        .kpi-card.highlight-cost {
          border-color: #818cf8;
          background: #eef2ff;
        }

        .kpi-card.highlight-profit {
          border-color: #86efac;
          background: #f0fdf4;
        }

        .kpi-label {
          font-size: 8.5px;
          font-weight: 700;
          color: #64748b;
          text-transform: uppercase;
          display: block;
        }

        .kpi-value {
          font-size: 13px;
          font-weight: 900;
          color: #0f172a;
          margin-top: 2px;
          display: block;
        }

        .kpi-card.highlight-cost .kpi-value {
          color: #4338ca;
        }

        .kpi-card.highlight-profit .kpi-value {
          color: #15803d;
        }

        .kpi-sub {
          font-size: 8px;
          color: #64748b;
          margin-top: 1px;
          display: block;
        }

        /* Secondary Badges */
        .secondary-grid {
          display: grid;
          grid-template-columns: 1fr 1fr;
          gap: 6px;
          margin-bottom: 12px;
        }

        .sec-box {
          border: 1px dashed #cbd5e1;
          border-radius: 6px;
          padding: 5px 8px;
          display: flex;
          align-items: center;
          justify-content: space-between;
          font-size: 9.5px;
          background: #ffffff;
        }

        /* Table */
        table {
          width: 100%;
          border-collapse: collapse;
          font-size: 9.5px;
        }

        th {
          background: #0f172a;
          color: #ffffff;
          font-weight: 700;
          text-transform: uppercase;
          letter-spacing: 0.3px;
          padding: 6px 6px;
          font-size: 8.5px;
          border: 1px solid #0f172a;
        }

        td {
          padding: 4.5px 6px;
          border: 1px solid #e2e8f0;
          vertical-align: middle;
        }

        .cat-row {
          background: #f1f5f9;
          page-break-inside: avoid;
        }

        .cat-name {
          font-size: 10px;
          color: #0f172a;
        }

        .sub-count {
          font-size: 8px;
          color: #64748b;
          font-weight: normal;
          margin-left: 4px;
        }

        .sub-row {
          background: #ffffff;
        }

        .sub-name {
          padding-left: 16px;
          color: #334155;
          font-weight: 500;
        }

        .text-right {
          text-align: right;
        }

        .font-indigo {
          color: #4338ca;
        }

        .font-green {
          color: #15803d;
        }

        .text-muted {
          color: #94a3b8;
        }

        .footer {
          margin-top: 14px;
          padding-top: 6px;
          border-top: 1px solid #cbd5e1;
          display: flex;
          justify-content: space-between;
          font-size: 8.5px;
          color: #64748b;
        }

        @media print {
          .no-print {
            display: none !important;
          }
          body {
            padding: 0;
          }
          th {
            background: #0f172a !important;
            color: #ffffff !important;
            -webkit-print-color-adjust: exact;
            print-color-adjust: exact;
          }
          .cat-row {
            background: #f1f5f9 !important;
            -webkit-print-color-adjust: exact;
            print-color-adjust: exact;
          }
          .kpi-card {
            -webkit-print-color-adjust: exact;
            print-color-adjust: exact;
          }
        }
      </style>
    </head>
    <body>
      <!-- Browser Top Action Bar -->
      <div class="no-print">
        <div>
          <strong style="font-size: 13px; color: #0f172a;">DOLLY POS — Inventory Valuation PDF Report</strong>
          <div style="font-size: 11px; color: #64748b; margin-top: 2px;">
            Ready to download or print. Use "Save as PDF" in the destination dropdown.
          </div>
        </div>
        <button class="btn btn-primary" onclick="window.print()">
          🖨️ Click to Print / Save as PDF
        </button>
      </div>

      <!-- Store Header -->
      <div class="store-header">
        <h1 class="store-title">Dolly Toys &amp; Kids Wear</h1>
        <div class="store-sub">Station Road, Dhule - 424001 (Maharashtra) | Phone: +91 94222 84084</div>
        <div class="report-title">Store Inventory Asset Valuation &amp; Stock Holding Report</div>
        <div style="font-size: 9px; color: #64748b; margin-top: 2px;">
          Generated on: <strong>${dateFormatted} at ${timeFormatted}</strong> | Active Products: <strong>${summary.total_skus} SKUs</strong>
        </div>
      </div>

      <!-- Top KPI Summary Cards -->
      <div class="kpi-grid">
        <div class="kpi-card">
          <span class="kpi-label">Total SKUs</span>
          <span class="kpi-value">${summary.total_skus}</span>
          <span class="kpi-sub">Active Products</span>
        </div>

        <div class="kpi-card">
          <span class="kpi-label">In-Stock Qty</span>
          <span class="kpi-value">${summary.total_stock_units} pcs</span>
          <span class="kpi-sub">On-Shelf Units</span>
        </div>

        <div class="kpi-card highlight-cost">
          <span class="kpi-label">Invested Valuation</span>
          <span class="kpi-value">${formatINR(summary.total_invested_valuation)}</span>
          <span class="kpi-sub">At Purchase Landed Cost</span>
        </div>

        <div class="kpi-card">
          <span class="kpi-label">Potential Retail</span>
          <span class="kpi-value">${formatINR(summary.total_potential_retail_value)}</span>
          <span class="kpi-sub">At Selling Price</span>
        </div>

        <div class="kpi-card highlight-profit">
          <span class="kpi-label">Expected Profit</span>
          <span class="kpi-value">${formatINR(summary.total_unrealized_profit)}</span>
          <span class="kpi-sub">Unrealized Gross</span>
        </div>

        <div class="kpi-card">
          <span class="kpi-label">Store Margin</span>
          <span class="kpi-value">${summary.overall_unrealized_margin_pct}%</span>
          <span class="kpi-sub">Overall Average</span>
        </div>
      </div>

      <!-- Secondary Dead Stock & Damaged Info -->
      <div class="secondary-grid">
        <div class="sec-box">
          <span>⚠️ <strong>Dead Stock (&gt;180 Days):</strong> ${summary.dead_stock_count} items</span>
          <span style="color: #b45309; font-weight: 700;">Trapped: ${formatINR(summary.dead_stock_trapped_valuation)}</span>
        </div>
        <div class="sec-box">
          <span>🛡️ <strong>Quarantined Damaged Pool:</strong> ${summary.damaged_units_count} pcs</span>
          <span style="color: #dc2626; font-weight: 700;">Loss: ${formatINR(summary.damaged_inventory_loss_val)}</span>
        </div>
      </div>

      <!-- Category Breakdown Table -->
      <table>
        <thead>
          <tr>
            <th style="width: 28%; text-align: left;">Category / Subcategory</th>
            <th style="width: 8%; text-align: right;">SKUs</th>
            <th style="width: 11%; text-align: right;">In-Stock Qty</th>
            <th style="width: 14%; text-align: right;">Invested Value (Cost)</th>
            <th style="width: 14%; text-align: right;">Potential Retail Val.</th>
            <th style="width: 13%; text-align: right;">Expected Profit</th>
            <th style="width: 6%; text-align: right;">Margin</th>
            <th style="width: 6%; text-align: right;">Share</th>
          </tr>
        </thead>
        <tbody>
          ${rowsHtml}
        </tbody>
      </table>

      <!-- Footer -->
      <div class="footer">
        <span>Confidential Internal Document — Dolly POS Version 2.0</span>
        <span>Page 1 of 1 • All financial amounts quantized in Indian Rupees (INR)</span>
      </div>

      <script>
        // Auto trigger print dialog after document is loaded
        window.addEventListener('DOMContentLoaded', () => {
          setTimeout(() => {
            window.print();
          }, 300);
        });
      </script>
    </body>
    </html>
  `;

  printWindow.document.open();
  printWindow.document.write(html);
  printWindow.document.close();
}
