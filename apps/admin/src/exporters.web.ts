// Report exports (browser): files are downloaded directly; PDF opens the browser's print dialog ("Save as PDF").
import * as XLSX from 'xlsx';
import type { PayrollResult } from '@statewide/shared';
import { ReportMeta, csvText, dailyRows, employeeRows, fileName, reportHtml, siteRows } from './exportRows';

export type { ReportMeta };

function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export async function exportCsv(r: PayrollResult, m: ReportMeta) {
  download(new Blob([csvText(r, m)], { type: 'text/csv;charset=utf-8' }), fileName(m, 'csv'));
}

export async function exportXlsx(r: PayrollResult, m: ReportMeta) {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(employeeRows(r, m)), m.labels.summary_sheet.slice(0, 31));
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(dailyRows(r, m)), m.labels.daily_sheet.slice(0, 31));
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(siteRows(r, m)), m.labels.sites_sheet.slice(0, 31));
  const data = XLSX.write(wb, { type: 'array', bookType: 'xlsx' });
  download(new Blob([data], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), fileName(m, 'xlsx'));
}

export async function exportPdf(r: PayrollResult, m: ReportMeta) {
  return printHtml(reportHtml(r, m), fileName(m, 'pdf'));
}

/** Opens the browser print dialog ("Save as PDF") for an HTML document. */
export async function printHtml(html: string, name: string) {
  // print from a hidden iframe so pop-up blockers do not interfere
  const frame = document.createElement('iframe');
  frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0';
  document.body.appendChild(frame);
  const doc = frame.contentWindow!.document;
  doc.open(); doc.write(html); doc.close();
  doc.title = name;
  setTimeout(() => {
    frame.contentWindow!.focus();
    frame.contentWindow!.print();
    setTimeout(() => frame.remove(), 60000);
  }, 300);
}
