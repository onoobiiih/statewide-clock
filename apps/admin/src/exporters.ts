// Report exports (mobile): CSV, Excel (.xlsx) and PDF, shared through the OS share sheet.
import * as FileSystem from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import * as Print from 'expo-print';
import * as XLSX from 'xlsx';
import type { PayrollResult } from '@statewide/shared';
import { ReportMeta, csvText, dailyRows, employeeRows, fileName, reportHtml, siteRows } from './exportRows';

export type { ReportMeta };

async function share(uri: string, mimeType: string, UTI?: string) {
  if (await Sharing.isAvailableAsync()) await Sharing.shareAsync(uri, { mimeType, UTI, dialogTitle: 'ONOOBI Timesheet' });
}

export function buildWorkbook(r: PayrollResult, m: ReportMeta) {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(employeeRows(r, m)), m.labels.summary_sheet.slice(0, 31));
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(dailyRows(r, m)), m.labels.daily_sheet.slice(0, 31));
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(siteRows(r, m)), m.labels.sites_sheet.slice(0, 31));
  return wb;
}

export async function exportCsv(r: PayrollResult, m: ReportMeta) {
  const uri = FileSystem.cacheDirectory + fileName(m, 'csv');
  await FileSystem.writeAsStringAsync(uri, csvText(r, m), { encoding: FileSystem.EncodingType.UTF8 });
  await share(uri, 'text/csv', 'public.comma-separated-values-text');
}

export async function exportXlsx(r: PayrollResult, m: ReportMeta) {
  const b64 = XLSX.write(buildWorkbook(r, m), { type: 'base64', bookType: 'xlsx' });
  const uri = FileSystem.cacheDirectory + fileName(m, 'xlsx');
  await FileSystem.writeAsStringAsync(uri, b64, { encoding: FileSystem.EncodingType.Base64 });
  await share(uri, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'org.openxmlformats.spreadsheetml.sheet');
}

export async function exportPdf(r: PayrollResult, m: ReportMeta) {
  const { uri } = await Print.printToFileAsync({ html: reportHtml(r, m), base64: false });
  const dest = FileSystem.cacheDirectory + fileName(m, 'pdf');
  await FileSystem.deleteAsync(dest, { idempotent: true }).catch(() => {});
  await FileSystem.moveAsync({ from: uri, to: dest }).catch(() => {});
  await share((await FileSystem.getInfoAsync(dest)).exists ? dest : uri, 'application/pdf', 'com.adobe.pdf');
}

/** Prints/shares any HTML document as PDF (used for the employee welcome letter). */
export async function printHtml(html: string, name: string) {
  const { uri } = await Print.printToFileAsync({ html, base64: false });
  const dest = FileSystem.cacheDirectory + name;
  await FileSystem.deleteAsync(dest, { idempotent: true }).catch(() => {});
  await FileSystem.moveAsync({ from: uri, to: dest }).catch(() => {});
  await share((await FileSystem.getInfoAsync(dest)).exists ? dest : uri, 'application/pdf', 'com.adobe.pdf');
}
