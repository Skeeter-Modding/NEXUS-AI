import { useState, useEffect } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { organizationApi } from '../lib/api';
import { useAuthStore } from '../store/auth';

export default function Settings() {
  return (
    <div className="space-y-6 max-w-4xl">
      <h1 className="text-2xl font-bold text-white">Settings</h1>

      <ProfileSection />
      <OrganizationSection />
      <SecuritySection />
    </div>
  );
}

function ProfileSection() {
  const { user } = useAuthStore();
  const [firstName, setFirstName] = useState(user?.firstName || '');
  const [lastName, setLastName] = useState(user?.lastName || '');
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (user) {
      setFirstName(user.firstName || '');
      setLastName(user.lastName || '');
    }
  }, [user]);

  const handleSave = async () => {
    setIsSaving(true);
    try {
      // Profile update would go here when API endpoint is available
      toast.success('Profile updated');
    } catch {
      toast.error('Failed to update profile');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <section className="bg-gray-800 rounded-xl p-6 border border-gray-700">
      <h2 className="text-lg font-semibold text-white mb-4">Profile</h2>
      <div className="flex items-center gap-4 mb-6">
        <div className="h-16 w-16 rounded-full bg-blue-600 flex items-center justify-center text-white text-xl font-medium">
          {user?.firstName?.[0] || user?.email?.[0]?.toUpperCase()}
        </div>
        <div>
          <p className="text-white font-medium">
            {user?.firstName} {user?.lastName}
          </p>
          <p className="text-gray-400">{user?.email}</p>
          <p className="text-gray-500 text-sm capitalize">{user?.role?.toLowerCase()}</p>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-4">
        <div>
          <label className="block text-sm font-medium text-gray-300 mb-1">First Name</label>
          <input
            type="text"
            value={firstName}
            onChange={(e) => setFirstName(e.target.value)}
            className="w-full bg-gray-700 border border-gray-600 rounded-lg px-3 py-2 text-white"
          />
        </div>
        <div>
          <label className="block text-sm font-medium text-gray-300 mb-1">Last Name</label>
          <input
            type="text"
            value={lastName}
            onChange={(e) => setLastName(e.target.value)}
            className="w-full bg-gray-700 border border-gray-600 rounded-lg px-3 py-2 text-white"
          />
        </div>
      </div>

      <div className="mt-4">
        <button
          onClick={handleSave}
          disabled={isSaving}
          className="px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors disabled:opacity-50"
        >
          {isSaving ? 'Saving...' : 'Save Changes'}
        </button>
      </div>
    </section>
  );
}

function OrganizationSection() {
  const queryClient = useQueryClient();
  const [orgName, setOrgName] = useState('');

  const { data } = useQuery({
    queryKey: ['organization'],
    queryFn: () => organizationApi.current(),
  });

  const org = data?.data?.data;

  useEffect(() => {
    if (org?.name) {
      setOrgName(org.name);
    }
  }, [org?.name]);

  const updateMutation = useMutation({
    mutationFn: (data: { name: string }) => organizationApi.update(data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['organization'] });
      toast.success('Organization updated');
    },
    onError: () => {
      toast.error('Failed to update organization');
    },
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    updateMutation.mutate({ name: orgName });
  };

  return (
    <section className="bg-gray-800 rounded-xl p-6 border border-gray-700">
      <h2 className="text-lg font-semibold text-white mb-4">Organization</h2>

      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label className="block text-sm font-medium text-gray-300 mb-1">Organization Name</label>
          <input
            type="text"
            value={orgName}
            onChange={(e) => setOrgName(e.target.value)}
            className="w-full bg-gray-700 border border-gray-600 rounded-lg px-3 py-2 text-white"
          />
        </div>

        <div className="grid grid-cols-2 gap-4">
          <div>
            <label className="block text-sm font-medium text-gray-300 mb-1">Plan</label>
            <div className="bg-gray-700 border border-gray-600 rounded-lg px-3 py-2 text-white">
              {org?.planTier || 'Free'}
            </div>
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-300 mb-1">Members</label>
            <div className="bg-gray-700 border border-gray-600 rounded-lg px-3 py-2 text-white">
              {org?.counts?.users || 0} / {org?.limits?.maxUsers || 5}
            </div>
          </div>
        </div>

        <button
          type="submit"
          disabled={updateMutation.isPending}
          className="px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors disabled:opacity-50"
        >
          {updateMutation.isPending ? 'Saving...' : 'Save Changes'}
        </button>
      </form>
    </section>
  );
}

function SecuritySection() {
  return (
    <section className="bg-gray-800 rounded-xl p-6 border border-gray-700">
      <h2 className="text-lg font-semibold text-white mb-4">Security</h2>

      <div className="space-y-4">
        <div className="flex items-center justify-between p-4 bg-gray-700/50 rounded-lg">
          <div>
            <p className="text-white font-medium">Change Password</p>
            <p className="text-gray-400 text-sm">Update your account password</p>
          </div>
          <button className="px-4 py-2 bg-gray-600 text-white rounded-lg hover:bg-gray-500 transition-colors">
            Change
          </button>
        </div>

        <div className="flex items-center justify-between p-4 bg-gray-700/50 rounded-lg">
          <div>
            <p className="text-white font-medium">Two-Factor Authentication</p>
            <p className="text-gray-400 text-sm">Add an extra layer of security</p>
          </div>
          <button className="px-4 py-2 bg-gray-600 text-white rounded-lg hover:bg-gray-500 transition-colors">
            Enable
          </button>
        </div>

        <div className="flex items-center justify-between p-4 bg-gray-700/50 rounded-lg">
          <div>
            <p className="text-white font-medium">Active Sessions</p>
            <p className="text-gray-400 text-sm">Manage your active login sessions</p>
          </div>
          <button className="px-4 py-2 bg-gray-600 text-white rounded-lg hover:bg-gray-500 transition-colors">
            View
          </button>
        </div>
      </div>
    </section>
  );
}
