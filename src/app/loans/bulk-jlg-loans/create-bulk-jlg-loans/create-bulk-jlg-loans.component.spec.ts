/**
 * Copyright since 2025 Mifos Initiative
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */

jest.mock('jspdf', () => ({ jsPDF: class {} }));
jest.mock('jspdf-autotable', () => ({ __esModule: true, default: (): void => undefined }));

import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { QueryList } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router } from '@angular/router';
import { Subject, of } from 'rxjs';

import { AlertService } from 'app/core/alert/alert.service';
import { PendingApprovalService } from 'app/core/maker-checker/pending-approval.service';
import { Dates } from 'app/core/utils/dates';
import { LoanProductService } from 'app/products/loan-products/services/loan-product.service';
import { SettingsService } from 'app/settings/settings.service';
import { LoansService } from '../../loans.service';
import { JlgBatchResponse, JlgMemberLoan } from '../bulk-jlg-loans.model';
import { CreateBulkJlgLoansComponent } from './create-bulk-jlg-loans.component';

const ASHA = { id: 4, displayName: 'Asha Rao' };
const BELA = { id: 5, displayName: 'Bela Nair' };

function loan(overrides: Partial<JlgMemberLoan>): JlgMemberLoan {
  return {
    member: ASHA,
    loanPurposeId: null,
    principal: 1000,
    numberOfRepayments: 12,
    interestRatePerPeriod: 2,
    externalId: null,
    linkAccountId: null,
    ...overrides
  };
}

describe('CreateBulkJlgLoansComponent', () => {
  let answer: Subject<JlgBatchResponse[]>;
  let http: { post: jest.Mock };
  let router: { navigate: jest.Mock };
  let alertService: { alert: jest.Mock };
  let pendingApproval: { handle: jest.Mock };
  let loanProductService: { initialize: jest.Mock };

  function create(
    loans: JlgMemberLoan[],
    choices: { details?: any; terms?: any; tranches?: any[]; template?: any; datatables?: any[] } = {}
  ) {
    answer = new Subject();
    http = { post: jest.fn(() => answer) };
    router = { navigate: jest.fn() };
    alertService = { alert: jest.fn() };
    pendingApproval = { handle: jest.fn(() => true) };
    loanProductService = { initialize: jest.fn() };
    TestBed.configureTestingModule({
      providers: [
        {
          provide: ActivatedRoute,
          useValue: {
            data: of({
              loansAccountTemplate: { group: { id: 7, name: 'Lotus', clientMembers: [
                    ASHA,
                    BELA
                  ] } },
              loanProductsBasicDetails: [
                { id: 1, productType: 'loan', name: 'JLG' },
                { id: 2, productType: 'working-capital', name: 'WC' }
              ]
            })
          }
        },
        { provide: Router, useValue: router },
        { provide: AlertService, useValue: alertService },
        { provide: PendingApprovalService, useValue: pendingApproval },
        { provide: LoanProductService, useValue: loanProductService },
        { provide: HttpClient, useValue: http },
        { provide: Dates, useValue: { formatDate: (date: unknown) => date && '15 January 2027' } },
        { provide: SettingsService, useValue: { language: { code: 'en' }, dateFormat: 'dd MMMM yyyy' } },
        LoansService
      ]
    });
    const component = TestBed.runInInjectionContext(() => new CreateBulkJlgLoansComponent());
    component.setTemplate({
      product: { id: 1 },
      currency: { code: 'USD', decimalPlaces: 2 },
      calendarOptions: [{ id: 70 }],
      loanPurposeOptions: [{ id: 9, name: 'Seeds' }],
      ...choices.template
    });
    component.detailsStep = {
      productSelected: { id: 1 },
      loansAccountDetailsForm: { valid: true },
      loansAccountDetails: {
        productId: 1,
        loanPurposeId: 3,
        externalId: '',
        linkAccountId: '',
        submittedOnDate: new Date(2027, 0, 1),
        expectedDisbursementDate: new Date(2027, 0, 15),
        ...choices.details
      }
    } as any;
    const terms = {
      principalAmount: 1000,
      numberOfRepayments: 12,
      repaymentEvery: 2,
      loanTermFrequency: 24,
      repaymentFrequencyType: 1,
      interestRatePerPeriod: 2,
      ...choices.terms
    };
    component.termsStep = {
      isFloatingRate: false,
      selectedRates: [],
      loansAccountTermsForm: { valid: true, getRawValue: () => terms },
      loansAccountTerms: terms,
      disbursementData: { disbursementData: choices.tranches ?? [] }
    } as any;
    component.chargesStep = { loansAccountCharges: { charges: [{ chargeId: 6, amount: 5 }] } } as any;
    component.membersStep = { loans, isValid: loans.length > 0 } as any;
    if (choices.datatables) {
      const datatables = new QueryList<any>();
      datatables.reset(choices.datatables.map((payload) => ({ payload })));
      component.loanDatatables = datatables;
    }
    return component;
  }

  const bodies = (component: CreateBulkJlgLoansComponent) =>
    component.buildRequests().map((request: any) => JSON.parse(request.body));

  const created = (requestId: number): JlgBatchResponse => ({
    requestId,
    statusCode: 200,
    body: JSON.stringify({ loanId: 100 + requestId, resourceId: 100 + requestId })
  });

  it('offers the active members and only the term loan products', () => {
    const component = create([]);
    expect(component.members).toEqual([
      ASHA,
      BELA
    ]);
    expect(component.loanProductsBasicDetails.map((product) => product.id)).toEqual([1]);
  });

  it('uses the forms of a term loan, also after a working capital loan was viewed', () => {
    create([]);
    expect(loanProductService.initialize).toHaveBeenCalledWith('loan');
  });

  it('sends one JLG loan per picked member, each with its own terms', () => {
    const [
      asha,
      bela
    ] = bodies(
      create([
        loan({}),
        loan({
          member: BELA,
          principal: 800,
          numberOfRepayments: 18,
          interestRatePerPeriod: 1.5,
          loanPurposeId: 9,
          externalId: 'jlg-5',
          linkAccountId: 32
        })
      ])
    );
    expect(asha).toMatchObject({
      loanType: 'jlg',
      clientId: 4,
      groupId: 7,
      productId: 1,
      principal: 1000,
      numberOfRepayments: 12,
      loanTermFrequency: 24,
      interestRatePerPeriod: 2,
      loanPurposeId: 3,
      charges: [{ chargeId: 6, amount: 5 }]
    });
    expect(bela).toMatchObject({
      loanType: 'jlg',
      clientId: 5,
      groupId: 7,
      principal: 800,
      numberOfRepayments: 18,
      // The term follows the repayments of this loan: 18 repayments, one every 2 periods.
      loanTermFrequency: 36,
      interestRatePerPeriod: 1.5,
      loanPurposeId: 9,
      externalId: 'jlg-5',
      linkAccountId: 32
    });
  });

  it('links every loan to the meeting of the group when the user asked for it', () => {
    const loans = [
      loan({}),
      loan({ member: BELA })
    ];
    expect(
      bodies(create(loans, { terms: { syncRepaymentsWithMeeting: true } })).map((body) => body.calendarId)
    ).toEqual([
      70,
      70
    ]);
  });

  it('does not link the loans to the meeting unless asked', () => {
    expect(bodies(create([loan({})]))[0]).not.toHaveProperty('calendarId');
  });

  it('asks for a standing instruction only where the member has a linked account', () => {
    const component = create(
      [
        loan({ linkAccountId: 31 }),
        loan({ member: BELA })
      ],
      { details: { createStandingInstructionAtDisbursement: true } }
    );
    expect(bodies(component).map((body) => body.createStandingInstructionAtDisbursement)).toEqual([
      true,
      false
    ]);
  });

  it('keeps the shared rate when a loan has none of its own', () => {
    const rates = { rates: [{ id: 1 }], interestRatePerPeriod: 4 };
    expect(bodies(create([loan({ interestRatePerPeriod: null })], { terms: rates }))[0]).toMatchObject(rates);
  });

  it('sends the data table steps with every loan', () => {
    const payload = { registeredTableName: 'dt_loan', data: { a: 1 } };
    const component = create(
      [
        loan({}),
        loan({ member: BELA })
      ],
      { datatables: [payload] }
    );
    expect(bodies(component).map((body) => body.datatables)).toEqual([
      [payload],
      [payload]
    ]);
  });

  it('creates the loans in one transaction, sends them once and opens the group', () => {
    const component = create([
      loan({}),
      loan({ member: BELA })
    ]);
    component.submit();
    component.submit();
    expect(http.post).toHaveBeenCalledTimes(1);
    expect(http.post.mock.calls[0][0]).toBe('/batches?enclosingTransaction=true');
    expect(component.isCommandRunning()).toBe(true);
    answer.next([
      created(1),
      created(2)
    ]);
    expect(component.isCommandRunning()).toBe(false);
    expect(router.navigate).toHaveBeenCalledWith([
      '/groups',
      7,
      'general'
    ]);
  });

  it('names the member Fineract refused, stays on the page and can be sent again', () => {
    const component = create([
      loan({}),
      loan({ member: BELA })
    ]);
    component.submit();
    const reason = 'The principal is too high.';
    answer.next([
      {
        requestId: 2,
        statusCode: 400,
        body: JSON.stringify({
          defaultUserMessage: 'Validation errors exist.',
          errors: [{ defaultUserMessage: reason }]
        })
      }
    ]);
    expect(alertService.alert).toHaveBeenCalledWith({ type: 'error', message: `Bela Nair: ${reason}` });
    expect(router.navigate).not.toHaveBeenCalled();
    component.submit();
    expect(http.post).toHaveBeenCalledTimes(2);
  });

  it('shows a refusal without a readable body', () => {
    const component = create([loan({})]);
    component.submit();
    answer.next([{ requestId: 1, statusCode: 500, body: '<html>' }]);
    expect(alertService.alert).toHaveBeenCalledWith({ type: 'error', message: 'Asha Rao: 500' });
  });

  it('tells when the applications wait for a checker', () => {
    const component = create([loan({})]);
    component.submit();
    const pending = { commandId: 12, rollbackTransaction: true };
    answer.next([{ requestId: 1, statusCode: 200, body: JSON.stringify(pending) }]);
    expect(pendingApproval.handle).toHaveBeenCalledWith(pending, [
      '/groups',
      7,
      'general'
    ]);
  });

  it.each([
    [
      0,
      true
    ],
    [
      502,
      true
    ],
    [
      400,
      false
    ],
    [
      403,
      false
    ]
  ])('after an error %s, treats the outcome as unknown: %s', (status, unknown) => {
    const component = create([loan({})]);
    component.submit();
    answer.error(new HttpErrorResponse({ status }));
    expect(component.outcomeUnknown()).toBe(unknown);
    component.submit();
    // Sending again after an unknown outcome could create every loan twice.
    expect(http.post).toHaveBeenCalledTimes(unknown ? 1 : 2);
  });

  it('does not claim success when an answer is missing', () => {
    const component = create([
      loan({}),
      loan({ member: BELA })
    ]);
    component.submit();
    answer.next([created(1)]);
    expect(component.outcomeUnknown()).toBe(true);
    expect(router.navigate).not.toHaveBeenCalled();
  });

  it('does not send the terms of the previous product while the new template loads', () => {
    const component = create([loan({})]);
    (component.detailsStep as any).productSelected = { id: 2 };
    component.submit();
    expect(component.applicationValid).toBe(false);
    expect(http.post).not.toHaveBeenCalled();
  });

  it('offers charges paid by account transfer only when every loan has a linked account', () => {
    expect(
      create([
        loan({ linkAccountId: 31 }),
        loan({ member: BELA })
      ]).everyLoanLinked
    ).toBe(false);
    TestBed.resetTestingModule();
    expect(create([loan({ linkAccountId: 31 })]).everyLoanLinked).toBe(true);
  });

  it('has no rate per loan when the rate floats or adds up chosen rates', () => {
    const component = create([loan({})]);
    expect(component.sharedInterestRate).toBe(2);
    (component.termsStep as any).selectedRates = [{ id: 1 }];
    expect(component.sharedInterestRate).toBeNull();
    (component.termsStep as any).selectedRates = [];
    (component.termsStep as any).isFloatingRate = true;
    expect(component.sharedInterestRate).toBeNull();
  });

  it('adds up the principals without float noise', () => {
    const component = create([
      loan({ principal: 0.1 }),
      loan({ member: BELA, principal: 0.2 })
    ]);
    expect(component.totalPrincipal).toBe(0.3);
  });

  it('shows the first loan until another member is chosen', () => {
    const component = create([
      loan({}),
      loan({ member: BELA })
    ]);
    expect(component.previewLoan?.member).toBe(ASHA);
    component.previewMemberId = 5;
    expect(component.previewLoan?.member).toBe(BELA);
  });
});
