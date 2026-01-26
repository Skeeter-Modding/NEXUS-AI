import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { organizationApi, billingApi } from '../lib/api';
import { useAuthStore } from '../store/auth';

export default function Dashboard() {
  const { user } = useAuthStore();

  const { data: orgData } = useQuery({
    queryKey: ['organization'],
    queryFn: () => organizationApi.current(),
  });

  const { data: usageData } = useQuery({
    queryKey: ['usage'],
    queryFn: () => billingApi.usage('month'),
  });

  const org = orgData?.data?.data;
  const usage = usageData?.data?.data;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-white">Dashboard</h1>
        <p className="text-gray-400 mt-1">
          Welcome back, {user?.firstName || user?.email}
        </p>
      </div>

      {/* Stats Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard
          title="API Calls"
          value={usage?.summary?.totalCalls || 0}
          subtitle="This month"
          color="blue"
        />
        <StatCard
          title="Tokens Used"
          value={formatNumber(usage?.summary?.totalTokens || 0)}
          subtitle="This month"
          color="green"
        />
        <StatCard
          title="Total Cost"
          value={`$${(usage?.summary?.totalCost || 0).toFixed(2)}`}
          subtitle="This month"
          color="purple"
        />
        <StatCard
          title="Projects"
          value={org?.counts?.projects || 0}
          subtitle="Active"
          color="orange"
        />
      </div>

      {/* Quick Actions */}
      <div className="bg-gray-800 rounded-xl p-6 border border-gray-700">
        <h2 className="text-lg font-semibold text-white mb-4">Quick Actions</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <QuickAction
            to="/playground"
            title="AI Playground"
            description="Test AI models in real-time"
            icon="🤖"
          />
          <QuickAction
            to="/projects"
            title="New Project"
            description="Create a new AI project"
            icon="📁"
          />
          <QuickAction
            to="/api-keys"
            title="API Keys"
            description="Manage your API access"
            icon="🔑"
          />
          <QuickAction
            to="/settings"
            title="Settings"
            description="Configure your account"
            icon="⚙️"
          />
        </div>
      </div>

      {/* Organization Info */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-gray-800 rounded-xl p-6 border border-gray-700">
          <h2 className="text-lg font-semibold text-white mb-4">Organization</h2>
          <dl className="space-y-3">
            <div className="flex justify-between">
              <dt className="text-gray-400">Name</dt>
              <dd className="text-white">{org?.name || '-'}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-gray-400">Plan</dt>
              <dd className="text-white">{org?.planTier || 'Free'}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-gray-400">Users</dt>
              <dd className="text-white">{org?.counts?.users || 0} / {org?.limits?.maxUsers || 5}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-gray-400">API Keys</dt>
              <dd className="text-white">{org?.counts?.apiKeys || 0}</dd>
            </div>
          </dl>
        </div>

        <div className="bg-gray-800 rounded-xl p-6 border border-gray-700">
          <h2 className="text-lg font-semibold text-white mb-4">Usage Limits</h2>
          <div className="space-y-4">
            <UsageBar
              label="API Calls"
              used={usage?.summary?.totalCalls || 0}
              limit={org?.limits?.maxApiCalls || 1000}
            />
            <UsageBar
              label="Tokens"
              used={usage?.summary?.totalTokens || 0}
              limit={500000}
            />
          </div>
        </div>
      </div>
    </div>
  );
}

function StatCard({
  title,
  value,
  subtitle,
  color,
}: {
  title: string;
  value: string | number;
  subtitle: string;
  color: 'blue' | 'green' | 'purple' | 'orange';
}) {
  const colors = {
    blue: 'bg-blue-500/10 border-blue-500/20',
    green: 'bg-green-500/10 border-green-500/20',
    purple: 'bg-purple-500/10 border-purple-500/20',
    orange: 'bg-orange-500/10 border-orange-500/20',
  };

  return (
    <div className={`rounded-xl p-5 border ${colors[color]}`}>
      <p className="text-sm text-gray-400">{title}</p>
      <p className="text-2xl font-bold text-white mt-1">{value}</p>
      <p className="text-xs text-gray-500 mt-1">{subtitle}</p>
    </div>
  );
}

function QuickAction({
  to,
  title,
  description,
  icon,
}: {
  to: string;
  title: string;
  description: string;
  icon: string;
}) {
  return (
    <Link
      to={to}
      className="block p-4 rounded-lg bg-gray-700/50 hover:bg-gray-700 border border-gray-600 transition-colors"
    >
      <span className="text-2xl">{icon}</span>
      <h3 className="text-white font-medium mt-2">{title}</h3>
      <p className="text-gray-400 text-sm mt-1">{description}</p>
    </Link>
  );
}

function UsageBar({ label, used, limit }: { label: string; used: number; limit: number }) {
  const percentage = Math.min((used / limit) * 100, 100);
  const isOverLimit = used >= limit;

  return (
    <div>
      <div className="flex justify-between text-sm mb-1">
        <span className="text-gray-400">{label}</span>
        <span className={isOverLimit ? 'text-red-400' : 'text-gray-300'}>
          {formatNumber(used)} / {formatNumber(limit)}
        </span>
      </div>
      <div className="h-2 bg-gray-700 rounded-full overflow-hidden">
        <div
          className={`h-full rounded-full transition-all ${
            isOverLimit ? 'bg-red-500' : percentage > 80 ? 'bg-yellow-500' : 'bg-blue-500'
          }`}
          style={{ width: `${percentage}%` }}
        />
      </div>
    </div>
  );
}

function formatNumber(num: number): string {
  if (num >= 1000000) return `${(num / 1000000).toFixed(1)}M`;
  if (num >= 1000) return `${(num / 1000).toFixed(1)}K`;
  return num.toString();
}
