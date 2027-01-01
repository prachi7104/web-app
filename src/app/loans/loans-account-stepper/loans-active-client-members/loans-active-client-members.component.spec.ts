/**
 * Copyright since 2025 Mifos Initiative
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */

import { TestBed } from '@angular/core/testing';
import { ActivatedRoute } from '@angular/router';
import { MatStepper } from '@angular/material/stepper';
import { CdkStepper } from '@angular/cdk/stepper';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { FaIconLibrary } from '@fortawesome/angular-fontawesome';
import { faArrowLeft, faArrowRight } from '@fortawesome/free-solid-svg-icons';
import { TranslateModule } from '@ngx-translate/core';
import { LoansActiveClientMembersComponent } from './loans-active-client-members.component';

describe('LoansActiveClientMembersComponent', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [
        LoansActiveClientMembersComponent,
        NoopAnimationsModule,
        TranslateModule.forRoot()
      ],
      providers: [
        { provide: ActivatedRoute, useValue: { snapshot: { params: {} } } },
        { provide: CdkStepper, useValue: {} },
        { provide: MatStepper, useValue: {} }
      ]
    }).compileComponents();
    TestBed.inject(FaIconLibrary).addIcons(faArrowLeft, faArrowRight);
  });

  it('offers the loan purposes of the template and keeps the one picked for a member', () => {
    const members: any[] = [
      { id: 1, displayName: 'Asha Rao' },
      { id: 2, displayName: 'Ravi Patel' }
    ];
    const fixture = TestBed.createComponent(LoansActiveClientMembersComponent);
    fixture.componentRef.setInput('activeClientMembers', members);
    fixture.componentRef.setInput('loanPurposeOptions', [
      { id: 11, name: 'Farming' },
      { id: 12, name: 'Education' }
    ]);
    fixture.detectChanges();

    fixture.nativeElement.querySelector('.mat-mdc-select-trigger').click();
    fixture.detectChanges();
    const options = Array.from(document.querySelectorAll<HTMLElement>('mat-option'));
    expect(options.map((option) => option.textContent.trim())).toEqual([
      'Farming',
      'Education'
    ]);

    options[1].click();
    expect(members.map((member) => member.loanPurposeId)).toEqual([
      12,
      undefined
    ]);
  });

  describe('linked savings accounts', () => {
    const members = (...selected: number[]) => [
      { id: 1, displayName: 'Asha Rao', principal: 400, selected: selected.includes(1) },
      { id: 2, displayName: 'Ravi Patel', principal: 600, selected: selected.includes(2) }
    ];

    const open = (activeClientMembers: any[], linkedAccounts: Map<number, { accountNo: string }> | null) => {
      const fixture = TestBed.createComponent(LoansActiveClientMembersComponent);
      fixture.componentRef.setInput('activeClientMembers', activeClientMembers);
      fixture.componentRef.setInput('linkedAccounts', linkedAccounts);
      fixture.detectChanges();
      return fixture;
    };

    it('shows the account of each member and marks a selected member without one', () => {
      const fixture = open(
        members(1, 2),
        new Map([[
            1,
            { accountNo: '000000071' }
          ]])
      );

      const cells = Array.from<HTMLElement>(fixture.nativeElement.querySelectorAll('td.mat-column-linkedAccount'));
      expect(cells.map((cell) => cell.textContent.trim())).toEqual([
        '000000071',
        'labels.text.No active account in the GSIM account'
      ]);
      expect(cells[1].querySelector('.missing-account')).not.toBeNull();
    });

    it('does not accept a selected member without an account', () => {
      const accounts = new Map([[
          1,
          { accountNo: '000000071' }
        ]]);

      expect(open(members(1, 2), accounts).componentInstance.isValid).toBe(false);
      expect(open(members(1), accounts).componentInstance.isValid).toBe(true);
    });

    it('has no account column and needs no account when the loans are not linked', () => {
      const fixture = open(members(1, 2), null);

      expect(fixture.nativeElement.querySelector('.mat-column-linkedAccount')).toBeNull();
      expect(fixture.componentInstance.isValid).toBe(true);
    });
  });
});
