import { useQuery, useMutation } from '@tanstack/react-query';
import { CheckIcon } from '@heroicons/react/24/outline';
import toast from 'react-hot-toast';
import { billingApi } from '../lib/api';

export default function Billing() {
  const { data: subscriptionData } = useQuery({
    queryKey: ['subscription'],
    queryFn: () => billingApi.subscription(),
  });

  const { data: plansData } = useQuery({
    queryKey: ['plans'],
    queryFn: () => billingApi.plans(),
  });

  const { data: invoicesData } = useQuery({
    queryKey: ['invoices'],
    queryFn: () => billingApi.invoices(),
  });

  const checkoutMutation = useMutation({
    mutationFn: (planId: string) => billingApi.checkout(planId),
    onSuccess: (response) => {
      window.location.href = response.data.data.checkoutUrl;
    },
    onError: () => {
      toast.error('Failed to start checkout');
    },
  });

  const portalMutation = useMutation({
    mutationFn: () => billingApi.portal(),
    onSuccess: (response) => {
      window.location.href = response.data.data.portalUrl;
    },
    onError: () => {
      toast.error('Failed to open billing portal');
    },
  });

  const subscription = subscriptionData?.data?.data;
  const plans = plansData?.data?.data?.plans || [];
  const invoices = invoicesData?.data?.data?.invoices || [];

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold text-white">Billing</h1>

      {/* Current Plan */}
      <section className="bg-gray-800 rounded-xl p-6 border border-gray-700">
        <h2 className="text-lg font-semibold text-white mb-4">Current Plan</h2>
        <div className="flex items-center justify-between">
          <div>
            <p className="text-2xl font-bold text-white">{subscription?.plan?.name || 'Free'}</p>
            <p className="text-gray-400">
              Status: <span className="text-green-400">{subscription?.status || 'Active'}</span>
            </p>
          </div>
          <button
            onClick={() => portalMutation.mutate()}
            className="px-4 py-2 bg-gray-700 text-white rounded-lg hover:bg-gray-600 transition-colors"
          >
            Manage Subscription
          </button>
        </div>

        {/* Usage */}
        <div className="grid grid-cols-3 gap-4 mt-6">
          <div className="bg-gray-700/50 rounded-lg p-4">
            <p className="text-gray-400 text-sm">API Calls</p>
            <p className="text-2xl font-bold text-white">{subscription?.usage?.apiCalls || 0}</p>
            <p className="text-gray-500 text-xs">of {subscription?.limits?.maxApiCalls?.toLocaleString() || '1,000'}</p>
          </div>
          <div className="bg-gray-700/50 rounded-lg p-4">
            <p className="text-gray-400 text-sm">Tokens Used</p>
            <p className="text-2xl font-bold text-white">{(subscription?.usage?.tokensUsed || 0).toLocaleString()}</p>
            <p className="text-gray-500 text-xs">this month</p>
          </div>
          <div className="bg-gray-700/50 rounded-lg p-4">
            <p className="text-gray-400 text-sm">Total Cost</p>
            <p className="text-2xl font-bold text-white">${(subscription?.usage?.costCents || 0) / 100}</p>
            <p className="text-gray-500 text-xs">this month</p>
          </div>
        </div>
      </section>

      {/* Plans */}
      <section>
        <h2 className="text-lg font-semibold text-white mb-4">Available Plans</h2>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          {plans.map((plan: any) => (
            <div
              key={plan.id}
              className={`bg-gray-800 rounded-xl p-6 border ${
                subscription?.plan?.id === plan.id ? 'border-blue-500' : 'border-gray-700'
              }`}
            >
              <h3 className="text-xl font-bold text-white">{plan.name}</h3>
              <p className="text-3xl font-bold text-white mt-2">
                ${plan.price}
                <span className="text-gray-400 text-sm font-normal">/mo</span>
              </p>

              <ul className="mt-4 space-y-2">
                <PlanFeature>{plan.features.maxUsers} users</PlanFeature>
                <PlanFeature>{plan.features.maxApiCalls.toLocaleString()} API calls/mo</PlanFeature>
                <PlanFeature>{(plan.features.maxTokensPerMonth / 1000).toFixed(0)}K tokens/mo</PlanFeature>
                <PlanFeature>{plan.features.support} support</PlanFeature>
              </ul>

              <button
                onClick={() => plan.id !== 'free' && checkoutMutation.mutate(plan.id)}
                disabled={subscription?.plan?.id === plan.id || plan.id === 'free'}
                className={`w-full mt-6 py-2 rounded-lg transition-colors ${
                  subscription?.plan?.id === plan.id
                    ? 'bg-gray-700 text-gray-400 cursor-default'
                    : plan.id === 'free'
                    ? 'bg-gray-700 text-gray-400 cursor-not-allowed'
                    : 'bg-blue-600 text-white hover:bg-blue-700'
                }`}
              >
                {subscription?.plan?.id === plan.id ? 'Current Plan' : 'Upgrade'}
              </button>
            </div>
          ))}
        </div>
      </section>

      {/* Invoices */}
      <section className="bg-gray-800 rounded-xl p-6 border border-gray-700">
        <h2 className="text-lg font-semibold text-white mb-4">Invoice History</h2>
        {invoices.length === 0 ? (
          <p className="text-gray-400">No invoices yet</p>
        ) : (
          <table className="w-full">
            <thead>
              <tr className="border-b border-gray-700">
                <th className="text-left text-gray-400 text-sm py-2">Date</th>
                <th className="text-left text-gray-400 text-sm py-2">Amount</th>
                <th className="text-left text-gray-400 text-sm py-2">Status</th>
                <th className="text-left text-gray-400 text-sm py-2">Invoice</th>
              </tr>
            </thead>
            <tbody>
              {invoices.map((invoice: any) => (
                <tr key={invoice.id} className="border-b border-gray-700/50">
                  <td className="py-3 text-white">
                    {new Date(invoice.createdAt).toLocaleDateString()}
                  </td>
                  <td className="py-3 text-white">${invoice.total}</td>
                  <td className="py-3">
                    <span
                      className={`px-2 py-1 text-xs rounded-full ${
                        invoice.status === 'PAID'
                          ? 'bg-green-500/20 text-green-400'
                          : 'bg-yellow-500/20 text-yellow-400'
                      }`}
                    >
                      {invoice.status}
                    </span>
                  </td>
                  <td className="py-3">
                    {invoice.invoicePdf && (
                      <a
                        href={invoice.invoicePdf}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-blue-400 hover:text-blue-300"
                      >
                        Download
                      </a>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}

function PlanFeature({ children }: { children: React.ReactNode }) {
  return (
    <li className="flex items-center gap-2 text-gray-300 text-sm">
      <CheckIcon className="h-4 w-4 text-green-400" />
      {children}
    </li>
  );
}
