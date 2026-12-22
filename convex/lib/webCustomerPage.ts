import {
  customerCounts,
  pageOfCustomers,
} from '../../lib/customers/customerPage';
import {
  customerMatchesWebRouteFilter,
  type WebCustomerRouteFilter,
} from '../../lib/recommendations/webCustomerFilter';
import type { CustomerLifecycleSnapshot } from '../customerLifecycle';
import type { CustomerState } from './customerIntelligence';

export function webCustomerPage(
  customers: readonly CustomerLifecycleSnapshot[],
  {
    routeFilter,
    stateFilter,
    search,
    pageIndex,
  }: {
    routeFilter: WebCustomerRouteFilter | null;
    stateFilter?: CustomerState | null;
    search: string;
    pageIndex: number;
  }
) {
  const term = search.trim().toLowerCase();
  const matched = customers.filter((customer) => {
    if (
      stateFilter === undefined
        ? !customerMatchesWebRouteFilter(customer, routeFilter)
        : stateFilter !== null && customer.customerState !== stateFilter
    )
      return false;
    return (
      !term ||
      [customer.name, customer.phone, customer.primaryProgramName].some(
        (value) => value?.toLowerCase().includes(term)
      )
    );
  });
  const page = pageOfCustomers(matched, pageIndex);
  return {
    total: customers.length,
    filtered: matched.length,
    counts: Object.fromEntries(customerCounts(customers)),
    ...page,
    rows: page.rows.map(
      ({
        customerId,
        name,
        customerState,
        lastVisitDaysAgo,
        visitCount,
        primaryProgramName,
        rewardThreshold,
        loyaltyProgress,
      }) => ({
        customerId,
        name,
        customerState,
        lastVisitDaysAgo,
        visitCount,
        primaryProgramName,
        rewardThreshold,
        loyaltyProgress,
      })
    ),
  };
}
