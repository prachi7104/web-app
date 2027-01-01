/**
 * Copyright since 2025 Mifos Initiative
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */

import { GsimSummaryResponse } from 'app/savings/gsim-account/gsim-account.model';

/** A savings account of `accountLinkingOptions` in the loan template: active and in the currency of the loan. */
export interface LinkableSavingsAccount {
  id: number;
  accountNo: string;
  productName?: string;
  /** Missing on a savings account of the group itself. */
  clientId?: number;
}

/** A GSIM account that the loans of a GLIM application can be linked to. */
export interface GsimLinkOption {
  /** GSIM account id. It is not a savings account id, so it must never be sent as `linkAccountId`. */
  id: number;
  accountNo: string;
  productName?: string;
  /** The member account each loan can be linked to, by client id. */
  memberAccounts: ReadonlyMap<number, LinkableSavingsAccount>;
}

/**
 * Lists the GSIM accounts a GLIM application can be linked to. Fineract links a loan only to an active savings
 * account of the same client, so a GSIM account without any such member account is left out.
 * @param {GsimSummaryResponse[]} gsimAccounts GSIM accounts of the group.
 * @param {LinkableSavingsAccount[]} linkableAccounts Savings accounts of the group that a loan can be linked to.
 */
export function gsimLinkOptions(
  gsimAccounts: GsimSummaryResponse[] | null | undefined,
  linkableAccounts: LinkableSavingsAccount[] | null | undefined
): GsimLinkOption[] {
  const linkableById = new Map(
    (linkableAccounts ?? []).map((account) => [
      account.id,
      account
    ])
  );
  return (gsimAccounts ?? [])
    .map((gsim) => {
      const memberAccounts = new Map<number, LinkableSavingsAccount>();
      for (const child of gsim.childGSIMAccounts ?? []) {
        const account = linkableById.get(child.id);
        if (account?.clientId && !memberAccounts.has(account.clientId)) {
          memberAccounts.set(account.clientId, account);
        }
      }
      const [firstAccount] = memberAccounts.values();
      return {
        id: gsim.gsimId,
        accountNo: gsim.accountNumber,
        productName: firstAccount?.productName,
        memberAccounts
      };
    })
    .filter((option) => option.memberAccounts.size > 0);
}
