/**
 * Copyright since 2025 Mifos Initiative
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */

import { GsimSummaryResponse } from 'app/savings/gsim-account/gsim-account.model';
import { gsimLinkOptions } from './gsim-link';

describe('gsimLinkOptions', () => {
  const gsim = (gsimId: number, ...childIds: number[]) =>
    ({
      gsimId,
      groupId: 1,
      accountNumber: `00000000${gsimId}`,
      childGSIMAccounts: childIds.map((id) => ({ id }))
    }) as GsimSummaryResponse;
  const account = (id: number, clientId?: number) => ({
    id,
    accountNo: `00000000${id}`,
    productName: 'Group Savings',
    clientId
  });

  it('offers the GSIM account itself, with the account of each member', () => {
    const [option] = gsimLinkOptions(
      [gsim(7, 71, 72)],
      [
        account(71, 4),
        account(72, 5)
      ]
    );

    expect(option).toEqual(expect.objectContaining({ id: 7, accountNo: '000000007', productName: 'Group Savings' }));
    expect([...option.memberAccounts.values()].map(({ clientId, id }) => `${clientId}: ${id}`)).toEqual([
      '4: 71',
      '5: 72'
    ]);
  });

  it('keeps the members of two GSIM accounts apart and ignores other savings accounts', () => {
    const options = gsimLinkOptions(
      [
        gsim(7, 71),
        gsim(8, 81)
      ],
      [
        account(71, 4),
        account(81, 4),
        account(90),
        account(91, 4)
      ]
    );

    expect(options.map((option) => option.memberAccounts.get(4).id)).toEqual([
      71,
      81
    ]);
  });

  it('leaves out member accounts that are not linkable, and a GSIM account that has no other', () => {
    const options = gsimLinkOptions(
      [
        gsim(7, 71, 72),
        gsim(8, 81)
      ],
      [account(71, 4)]
    );

    expect(options.map((option) => option.id)).toEqual([7]);
    expect([...options[0].memberAccounts.keys()]).toEqual([4]);
  });

  it('offers nothing when the group has no GSIM accounts or the template no savings accounts', () => {
    expect(gsimLinkOptions(null, [account(71, 4)])).toEqual([]);
    expect(gsimLinkOptions([gsim(7, 71)], undefined)).toEqual([]);
  });
});
