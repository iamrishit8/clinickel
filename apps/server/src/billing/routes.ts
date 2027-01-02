/** The price list and bills over HTTP. */
import type { UpiGateway } from '@clinickel/adapters';
import type { IssuingPoint } from '@clinickel/core';
import type { Database } from '@clinickel/db';
import { apiRoutes } from '../api.ts';
import type { Auth } from '../auth/service.ts';
import { countCash, openCash, readCash } from './cash.ts';
import {
  cancelBill,
  checkPayment,
  refundMoney,
  strikePayment,
  issueBill,
  saveService,
  setGstin,
  setUpiId,
  takePayment,
} from './commands.ts';
import {
  askDiscount,
  decideDiscount,
  issueApprovedBill,
  readDiscountRequests,
  readDiscountsWaiting,
  setDiscountLimit,
} from './discounts.ts';
import { payExpense, readExpenses, recordExpense, saveVendor, strikeExpense } from './expenses.ts';
import { readBookFile, readGstReport } from './gst.ts';
import {
  readDayBills,
  readDues,
  readPatientBills,
  readPriceList,
  readUpiQr,
  readUpiStatus,
} from './queries.ts';

export function billingRoutes(
  database: Database,
  auth: Auth,
  point: IssuingPoint,
  upi?: UpiGateway,
) {
  const { routes, read, poll, ask, write } = apiRoutes(database, auth);

  read('/prices', readPriceList);
  write('/services/save', saveService);
  write('/gstin', setGstin);
  ask('/day', readDayBills);
  ask('/patient', readPatientBills);
  write('/issue', issueBill(point));
  write('/upi-id', setUpiId);
  ask('/upi/code', readUpiQr(upi));
  ask('/upi/status', readUpiStatus(upi));
  write('/pay', takePayment(upi));
  write('/payment-check', checkPayment);
  ask('/dues', readDues);
  write('/cancel', cancelBill(point));
  write('/refund', refundMoney);
  write('/strike', strikePayment);
  write('/discount-limit', setDiscountLimit);
  write('/discounts/ask', askDiscount);
  write('/discounts/decide', decideDiscount);
  write('/discounts/issue', issueApprovedBill(point));
  ask('/cash', readCash);
  write('/cash/open', openCash);
  write('/cash/count', countCash);
  ask('/expenses', readExpenses);
  write('/expenses/record', recordExpense);
  write('/expenses/pay', payExpense);
  write('/expenses/strike', strikeExpense);
  write('/vendors/save', saveVendor);
  ask('/gst', readGstReport);
  ask('/books/file', readBookFile);
  read('/discounts', readDiscountRequests);
  poll('/discounts/waiting', readDiscountsWaiting);
  return routes;
}
