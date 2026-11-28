import { formatINR } from './formatters';

export interface PnlReportData {
  period?: string;
  start_date?: string;
  end_date?: string;
  bill_count: number;
  total_units_sold?: number;
  total_sales: number;
  total_refunds: number;
  cash_refunds?: number;
  exchange_refunds?: number;
  store_credit_refunds?: number;
  gross_tax?: number;
  returned_tax?: number;
  net_tax?: number;
  total_tax: number;
  net_sales: number;
  gross_cogs?: number;
  returned_cogs?: number;
  total_cogs: number;
  gross_profit: number;
  gross_margin_percent: number;
  expenses_total: number;
  expense_breakdown?: Array<{ category: string; amount: number }>;
  take_home_net_profit: number;
}

export function printPnlReport(data: PnlReportData, periodLabel: string = 'Current Period'): void {
  if (!data) {
    alert('P&L data is still loading or incomplete.');
    return;
  }

  const printWindow = window.open('', '_blank');
  if (!printWindow) {
    alert('Please allow popups to open or print the Executive P&L PDF report.');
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

  const grossSales = data.total_sales ?? 0;
  const cashRefunds = (data.cash_refunds ?? 0) + (data.store_credit_refunds ?? 0);
  const exchangeRefunds = data.exchange_refunds ?? 0;
  const totalReturns = data.total_refunds ?? (cashRefunds + exchangeRefunds);
  const grossTax = data.gross_tax ?? data.total_tax ?? 0;
  const returnedTax = data.returned_tax ?? 0;
  const netTax = data.net_tax ?? Math.max(0, grossTax - returnedTax);
  const netSales = data.net_sales ?? Math.max(0, grossSales - cashRefunds - netTax);

  const grossCogs = data.gross_cogs ?? data.total_cogs ?? 0;
  const returnedCogs = data.returned_cogs ?? 0;
  const netCogs = data.total_cogs ?? 0;

  const grossProfit = data.gross_profit ?? (netSales - netCogs);
  const grossMarginPct = data.gross_margin_percent ?? (netSales > 0 ? (grossProfit / netSales * 100) : 0);

  const expensesTotal = data.expenses_total ?? 0;
  const netProfit = data.take_home_net_profit ?? (grossProfit - expensesTotal);
  const netMarginPct = netSales > 0 ? (netProfit / netSales * 100) : 0;

  const expenseRowsHtml = (data.expense_breakdown && data.expense_breakdown.length > 0)
    ? data.expense_breakdown.map(e => `
        <tr class="sub-row">
          <td class="pl-4">↳ ${e.category.replace(/_/g, ' ').toUpperCase()}</td>
          <td class="text-right">${formatINR(e.amount)}</td>
        </tr>
      `).join('')
    : `
        <tr class="sub-row">
          <td class="pl-4">↳ General Operating Overhead</td>
          <td class="text-right">${formatINR(expensesTotal)}</td>
        </tr>
      `;

  const html = `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <title>Dolly Toys - Executive P&L Statement (${periodLabel})</title>
  <style>
    @page {
      size: A4 portrait;
      margin: 12mm 15mm 15mm 15mm;
    }
    * {
      box-sizing: border-box;
      margin: 0;
      padding: 0;
    }
    body {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
      color: #1e293b;
      background: #ffffff;
      font-size: 11pt;
      line-height: 1.4;
    }
    .header {
      border-bottom: 2px solid #0f172a;
      padding-bottom: 12px;
      margin-bottom: 16px;
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
    }
    .brand-title {
      font-size: 18pt;
      font-weight: 900;
      color: #be185d;
      letter-spacing: -0.5px;
      text-transform: uppercase;
    }
    .brand-sub {
      font-size: 9pt;
      color: #64748b;
      margin-top: 2px;
    }
    .doc-meta {
      text-align: right;
      font-size: 9pt;
      color: #475569;
    }
    .doc-badge {
      display: inline-block;
      background: #0f172a;
      color: #ffffff;
      font-size: 8pt;
      font-weight: 800;
      padding: 3px 8px;
      border-radius: 4px;
      text-transform: uppercase;
      letter-spacing: 0.5px;
      margin-bottom: 4px;
    }
    .kpi-grid {
      display: grid;
      grid-template-columns: repeat(4, 1fr);
      gap: 10px;
      margin-bottom: 16px;
    }
    .kpi-card {
      border: 1px solid #e2e8f0;
      border-radius: 8px;
      padding: 10px;
      background: #f8fafc;
    }
    .kpi-label {
      font-size: 7.5pt;
      font-weight: 700;
      color: #64748b;
      text-transform: uppercase;
      letter-spacing: 0.5px;
    }
    .kpi-value {
      font-size: 13pt;
      font-weight: 900;
      color: #0f172a;
      font-family: ui-monospace, monospace;
      margin-top: 2px;
    }
    .kpi-sub {
      font-size: 7.5pt;
      color: #64748b;
      margin-top: 2px;
    }
    .kpi-highlight {
      background: #fdf2f8;
      border-color: #fbcfe8;
    }
    .kpi-highlight .kpi-value {
      color: #be185d;
    }
    .kpi-gst {
      background: #faf5ff;
      border-color: #e9d5ff;
    }
    .kpi-gst .kpi-value {
      color: #7e22ce;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      margin-bottom: 16px;
    }
    th, td {
      padding: 6px 10px;
      font-size: 9.5pt;
    }
    thead th {
      background: #0f172a;
      color: #ffffff;
      font-weight: 700;
      text-transform: uppercase;
      font-size: 8pt;
      letter-spacing: 0.5px;
    }
    .section-header {
      background: #f1f5f9;
      font-weight: 800;
      font-size: 9pt;
      color: #0f172a;
      border-top: 1px solid #cbd5e1;
      border-bottom: 1px solid #cbd5e1;
      text-transform: uppercase;
    }
    .sub-row td {
      color: #475569;
      font-size: 9pt;
      border-bottom: 1px dashed #e2e8f0;
    }
    .tax-box-row {
      background: #faf5ff;
    }
    .tax-box-row td {
      color: #6b21a8;
      font-size: 8.5pt;
      border-bottom: 1px solid #f3e8ff;
    }
    .total-row {
      font-weight: 800;
      background: #f8fafc;
      border-top: 1px solid #94a3b8;
      border-bottom: 2px solid #0f172a;
    }
    .net-profit-row {
      font-weight: 900;
      font-size: 11pt;
      background: #fdf2f8;
      color: #be185d;
      border-top: 2px solid #be185d;
      border-bottom: 3px double #be185d;
    }
    .text-right {
      text-align: right;
      font-family: ui-monospace, monospace;
    }
    .pl-4 {
      padding-left: 24px;
    }
    .pl-6 {
      padding-left: 36px;
    }
    .font-bold {
      font-weight: 700;
    }
    .footer {
      margin-top: 24px;
      padding-top: 12px;
      border-top: 1px solid #cbd5e1;
      display: flex;
      justify-content: space-between;
      align-items: flex-end;
      font-size: 8pt;
      color: #64748b;
    }
    .sign-box {
      text-align: center;
      width: 180px;
    }
    .sign-line {
      border-top: 1px solid #0f172a;
      margin-top: 36px;
      padding-top: 4px;
      font-weight: 700;
      color: #0f172a;
      font-size: 8pt;
    }
    @media print {
      body {
        -webkit-print-color-adjust: exact;
        print-color-adjust: exact;
      }
    }
  </style>
</head>
<body>
  <!-- Header -->
  <div class="header">
    <div>
      <div class="brand-title">Dolly Toys & Kids Wear</div>
      <div class="brand-sub">Main Road, Opp Nagar Palika, Dhule, Maharashtra • Ph: 94222 84090</div>
      <div class="brand-sub">GSTIN / Tax ID: 27AABFD1234F1Z5 • Store POS Version 2.0</div>
    </div>
    <div class="doc-meta">
      <span class="doc-badge">Official Financial Audit</span>
      <div><strong>Period:</strong> ${periodLabel}</div>
      <div><strong>Date:</strong> ${dateFormatted} ${timeFormatted}</div>
      <div><strong>Auditor:</strong> Somesh Bang (Owner)</div>
    </div>
  </div>

  <!-- Key Highlights Cards -->
  <div class="kpi-grid">
    <div class="kpi-card">
      <div class="kpi-label">Gross Sales Turnover</div>
      <div class="kpi-value">${formatINR(grossSales)}</div>
      <div class="kpi-sub">${data.bill_count || 0} Bills Billed</div>
    </div>
    <div class="kpi-card kpi-gst">
      <div class="kpi-label">Net GST Liability</div>
      <div class="kpi-value">${formatINR(netTax)}</div>
      <div class="kpi-sub">Collected ${formatINR(grossTax)} − Refunded ${formatINR(returnedTax)}</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Wholesale Landed COGS</div>
      <div class="kpi-value">${formatINR(netCogs)}</div>
      <div class="kpi-sub">Trading Gross Margin: ${grossMarginPct.toFixed(1)}%</div>
    </div>
    <div class="kpi-card kpi-highlight">
      <div class="kpi-label">Take-Home Net Profit</div>
      <div class="kpi-value">${formatINR(netProfit)}</div>
      <div class="kpi-sub">Net Profit Margin: ${netMarginPct.toFixed(1)}%</div>
    </div>
  </div>

  <!-- Audited P&L Table -->
  <table>
    <thead>
      <tr>
        <th style="width: 75%;">PARTICULARS & FINANCIAL ACCOUNTING HEADS</th>
        <th style="width: 25%; text-align: right;">AMOUNT (₹)</th>
      </tr>
    </thead>
    <tbody>
      <!-- SECTION 1: REVENUE -->
      <tr class="section-header">
        <td colspan="2">1. Operating Revenue & Turnover</td>
      </tr>
      <tr class="sub-row">
        <td class="pl-4">Gross Customer Billings (Turnover)</td>
        <td class="text-right">${formatINR(grossSales)}</td>
      </tr>
      <tr class="sub-row">
        <td class="pl-4">Less: Customer Cash & Till Refunds</td>
        <td class="text-right text-rose">- ${formatINR(cashRefunds)}</td>
      </tr>
      ${exchangeRefunds > 0 ? `
      <tr class="sub-row" style="color: #6b21a8; font-style: italic;">
        <td class="pl-6">↳ Item Exchanges (Swaps Settled via Replacement Bills)</td>
        <td class="text-right">${formatINR(exchangeRefunds)}</td>
      </tr>
      ` : ''}
      
      <!-- AUDIT BREAKDOWN: GST COLLECTED VS GST REFUNDED -->
      <tr class="tax-box-row">
        <td class="pl-4 font-bold">GST Tax Reserve Accounting:</td>
        <td class="text-right font-bold"></td>
      </tr>
      <tr class="tax-box-row">
        <td class="pl-6">↳ Gross GST Collected on Sales Bills</td>
        <td class="text-right">${formatINR(grossTax)}</td>
      </tr>
      <tr class="tax-box-row">
        <td class="pl-6">↳ Less: GST Refunded / Reversed on Returns</td>
        <td class="text-right">- ${formatINR(returnedTax)}</td>
      </tr>
      <tr class="tax-box-row">
        <td class="pl-6 font-bold">↳ Net GST Payable to Government</td>
        <td class="text-right font-bold">${formatINR(netTax)}</td>
      </tr>

      <tr class="sub-row font-bold">
        <td class="pl-4">Less: Net GST Liability (Govt Tax Reserve)</td>
        <td class="text-right">- ${formatINR(netTax)}</td>
      </tr>
      <tr class="total-row">
        <td>= NET STORE OPERATING REVENUE (EXCLUDING GST)</td>
        <td class="text-right">${formatINR(netSales)}</td>
      </tr>

      <!-- SECTION 2: COGS -->
      <tr class="section-header">
        <td colspan="2">2. Cost of Goods Sold (Wholesale Landed COGS)</td>
      </tr>
      <tr class="sub-row">
        <td class="pl-4">Gross Wholesale Cost of Sold Items</td>
        <td class="text-right">${formatINR(grossCogs)}</td>
      </tr>
      ${returnedCogs > 0 ? `
      <tr class="sub-row">
        <td class="pl-4">Less: Landed Cost of Returned Restocked Goods</td>
        <td class="text-right">- ${formatINR(returnedCogs)}</td>
      </tr>
      ` : ''}
      <tr class="sub-row font-bold">
        <td class="pl-4">Net Landed Cost of Products Sold</td>
        <td class="text-right">${formatINR(netCogs)}</td>
      </tr>
      <tr class="total-row">
        <td>= REALIZED GROSS TRADING PROFIT (Margin: ${grossMarginPct.toFixed(1)}%)</td>
        <td class="text-right">${formatINR(grossProfit)}</td>
      </tr>

      <!-- SECTION 3: OPERATING EXPENSES -->
      <tr class="section-header">
        <td colspan="2">3. Operating Overheads & Store Expenses (OPEX)</td>
      </tr>
      ${expenseRowsHtml}
      <tr class="total-row">
        <td>= TOTAL STORE OPERATING EXPENDITURES</td>
        <td class="text-right">${formatINR(expensesTotal)}</td>
      </tr>

      <!-- SECTION 4: NET TAKE HOME -->
      <tr class="section-header">
        <td colspan="2">4. Final Store Earnings & Net Retained Profit</td>
      </tr>
      <tr class="net-profit-row">
        <td>= TAKE-HOME NET STORE PROFIT (Margin: ${netMarginPct.toFixed(1)}%)</td>
        <td class="text-right">${formatINR(netProfit)}</td>
      </tr>
    </tbody>
  </table>

  <!-- Explanatory Accounting Note -->
  <div style="font-size: 8pt; color: #64748b; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 6px; padding: 8px 12px; margin-bottom: 16px;">
    <strong>Audit Note on GST Treatment:</strong> GST is collected on behalf of the Central/State Government (CGST/SGST). When a customer returns a taxable item, the tax liability is lawfully reversed via Credit Note (Section 34, CGST Act). Only Net GST (${formatINR(netTax)}) is payable to the Government. Real store earnings equal Net Revenue minus wholesale product cost minus store operating expenses.
  </div>

  <!-- Signatures -->
  <div class="footer">
    <div>
      <div>Verified by Dolly POS Version 2.0 Business Intelligence Engine.</div>
      <div>Confidential Financial Statement • Dolly Toys & Kids Wear, Dhule</div>
    </div>
    <div class="sign-box">
      <div class="sign-line">Somesh Bang (Proprietor)</div>
    </div>
  </div>

  <script>
    window.onload = function() {
      window.print();
    };
  </script>
</body>
</html>
  `;

  printWindow.document.open();
  printWindow.document.write(html);
  printWindow.document.close();
}
