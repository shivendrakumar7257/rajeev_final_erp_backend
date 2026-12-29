import { Router } from 'express';
import { authenticate } from '../../../middlewares/authenticate.js';
import { sendSuccess } from '../../../utils/response.js';
import { requireOnboardedUser } from '../../access/authorization.service.js';
import { bonusService } from '../bonuses/bonus.service.js';
import { expenseService } from '../expenses/expense.service.js';
import { loanService } from '../loans/loan.service.js';
import { requirePhase12Scope } from './phase12.helpers.js';
import { phase12PayrollIntegrationService } from './phase12-payroll-integration.service.js';

export const financialSummaryRouter = Router();
financialSummaryRouter.use(authenticate, requireOnboardedUser);

financialSummaryRouter.get('/financial-summary', async (req, res, next) => {
  try {
    await requirePhase12Scope(
      req.auth!,
      [
        'HR_LOAN_MANAGEMENT',
        'HR_EXPENSE_MANAGEMENT',
        'HR_BONUS_MANAGEMENT',
        'HR_STATUTORY_REPORTS',
        'HR_FINANCIAL_REPORT_EXPORT',
      ],
      'READ',
    );
    const branchId = typeof req.query.branchId === 'string' ? req.query.branchId : undefined;
    const loans = await loanService.getDashboard(req.auth!, branchId).catch(() => null);
    const expenses = await expenseService.getDashboard(req.auth!, branchId).catch(() => null);
    const bonuses = await bonusService.getDashboard(req.auth!, branchId).catch(() => null);
    const integration = await phase12PayrollIntegrationService.reconcileFinancialInputs(req.auth!.organizationId);
    sendSuccess(res, 200, 'Financial summary retrieved', {
      loans,
      expenses,
      bonuses,
      payrollIntegration: integration,
    });
  } catch (err) {
    next(err);
  }
});
