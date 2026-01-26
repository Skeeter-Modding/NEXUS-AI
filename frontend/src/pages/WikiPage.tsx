import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useParams, Link, useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import { wikiApi } from '../lib/api';
import { useAuthStore } from '../store/auth';

export default function WikiPage() {
  const { slug } = useParams<{ slug: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { user } = useAuthStore();
  const [showRevisions, setShowRevisions] = useState(false);

  const { data, isLoading, error } = useQuery({
    queryKey: ['wiki-page', slug],
    queryFn: () => wikiApi.getPageBySlug(slug!),
    enabled: !!slug,
  });

  const { data: revisionsData } = useQuery({
    queryKey: ['wiki-revisions', data?.data?.data?.id],
    queryFn: () => wikiApi.getRevisions(data?.data?.data?.id),
    enabled: showRevisions && !!data?.data?.data?.id,
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => wikiApi.deletePage(id),
    onSuccess: () => {
      toast.success('Page deleted');
      queryClient.invalidateQueries({ queryKey: ['wiki-pages'] });
      navigate('/wiki');
    },
    onError: () => {
      toast.error('Failed to delete page');
    },
  });

  const restoreMutation = useMutation({
    mutationFn: ({ pageId, revisionId }: { pageId: string; revisionId: string }) =>
      wikiApi.restoreRevision(pageId, revisionId),
    onSuccess: () => {
      toast.success('Revision restored');
      queryClient.invalidateQueries({ queryKey: ['wiki-page', slug] });
      queryClient.invalidateQueries({ queryKey: ['wiki-revisions'] });
      setShowRevisions(false);
    },
    onError: () => {
      toast.error('Failed to restore revision');
    },
  });

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-12">
        <div className="w-8 h-8 border-2 border-blue-500 border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  if (error || !data?.data?.data) {
    return (
      <div className="text-center py-12">
        <h1 className="text-2xl font-bold text-white mb-4">Page Not Found</h1>
        <p className="text-gray-400 mb-4">The requested wiki page could not be found.</p>
        <Link
          to="/wiki"
          className="inline-flex items-center gap-2 px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors"
        >
          Back to Wiki
        </Link>
      </div>
    );
  }

  const page = data.data.data;
  const toc = page.tableOfContents || [];
  const revisions = revisionsData?.data?.data || [];
  const canEdit = user?.role === 'OWNER' || user?.role === 'ADMIN' || user?.id === page.author?.id;
  const canDelete = user?.role === 'OWNER' || user?.role === 'ADMIN';

  const handleDelete = () => {
    if (window.confirm('Are you sure you want to delete this page? This action cannot be undone.')) {
      deleteMutation.mutate(page.id);
    }
  };

  return (
    <div className="flex gap-6">
      {/* Main Content */}
      <article className="flex-1 min-w-0">
        {/* Breadcrumbs */}
        <nav className="flex items-center gap-2 text-sm text-gray-400 mb-4">
          <Link to="/wiki" className="hover:text-white transition-colors">Wiki</Link>
          {page.category && (
            <>
              <span>/</span>
              <Link
                to={`/wiki?category=${page.category.id}`}
                className="hover:text-white transition-colors"
              >
                {page.category.name}
              </Link>
            </>
          )}
          {page.parent && (
            <>
              <span>/</span>
              <Link
                to={`/wiki/${page.parent.slug}`}
                className="hover:text-white transition-colors"
              >
                {page.parent.title}
              </Link>
            </>
          )}
          <span>/</span>
          <span className="text-gray-300">{page.title}</span>
        </nav>

        {/* Header */}
        <header className="mb-6">
          {page.coverImage && (
            <div className="h-48 rounded-xl overflow-hidden mb-4">
              <img
                src={page.coverImage}
                alt=""
                className="w-full h-full object-cover"
              />
            </div>
          )}
          <div className="flex items-start justify-between gap-4">
            <div>
              <h1 className="text-3xl font-bold text-white flex items-center gap-3">
                {page.icon && <span>{page.icon}</span>}
                {page.title}
              </h1>
              {page.status === 'DRAFT' && (
                <span className="inline-block mt-2 px-3 py-1 bg-yellow-600/20 text-yellow-400 text-sm rounded">
                  Draft - Not Published
                </span>
              )}
            </div>
            <div className="flex items-center gap-2">
              {canEdit && (
                <Link
                  to={`/wiki/${page.slug}/edit`}
                  className="px-4 py-2 bg-gray-700 text-white rounded-lg hover:bg-gray-600 transition-colors flex items-center gap-2"
                >
                  <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
                  </svg>
                  Edit
                </Link>
              )}
              {canDelete && (
                <button
                  onClick={handleDelete}
                  className="px-4 py-2 bg-red-600/20 text-red-400 rounded-lg hover:bg-red-600/30 transition-colors"
                >
                  Delete
                </button>
              )}
            </div>
          </div>
          <div className="flex items-center gap-4 mt-4 text-sm text-gray-400">
            <span className="flex items-center gap-1">
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
              </svg>
              {page.author?.firstName || page.author?.email}
            </span>
            <span className="flex items-center gap-1">
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
              </svg>
              {new Date(page.updatedAt).toLocaleDateString()}
            </span>
            <span className="flex items-center gap-1">
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" />
              </svg>
              {page.viewCount} views
            </span>
            <button
              onClick={() => setShowRevisions(!showRevisions)}
              className="flex items-center gap-1 hover:text-white transition-colors"
            >
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
              </svg>
              History
            </button>
          </div>
          {page.tags?.length > 0 && (
            <div className="flex flex-wrap gap-2 mt-4">
              {page.tags.map((tag: string) => (
                <span
                  key={tag}
                  className="px-3 py-1 bg-gray-700 text-gray-300 text-sm rounded-full"
                >
                  #{tag}
                </span>
              ))}
            </div>
          )}
        </header>

        {/* Revisions Panel */}
        {showRevisions && (
          <div className="bg-gray-800 rounded-xl p-4 border border-gray-700 mb-6">
            <h3 className="text-lg font-semibold text-white mb-4">Version History</h3>
            {revisions.length > 0 ? (
              <div className="space-y-2">
                {revisions.map((revision: any) => (
                  <div
                    key={revision.id}
                    className="flex items-center justify-between p-3 bg-gray-700/50 rounded-lg"
                  >
                    <div>
                      <div className="text-white font-medium">
                        Version {revision.version}
                      </div>
                      <div className="text-sm text-gray-400">
                        {revision.author?.firstName || revision.author?.email} -{' '}
                        {new Date(revision.createdAt).toLocaleString()}
                      </div>
                      {revision.changeNote && (
                        <div className="text-sm text-gray-500 mt-1">{revision.changeNote}</div>
                      )}
                    </div>
                    <button
                      onClick={() =>
                        restoreMutation.mutate({ pageId: page.id, revisionId: revision.id })
                      }
                      disabled={restoreMutation.isPending}
                      className="px-3 py-1 bg-blue-600 text-white text-sm rounded hover:bg-blue-700 transition-colors disabled:opacity-50"
                    >
                      Restore
                    </button>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-gray-400">No revision history available</p>
            )}
          </div>
        )}

        {/* Content */}
        <div className="bg-gray-800 rounded-xl p-6 border border-gray-700">
          <MarkdownContent content={page.content} />
        </div>

        {/* Child Pages */}
        {page.children?.length > 0 && (
          <div className="mt-6">
            <h2 className="text-lg font-semibold text-white mb-4">Subpages</h2>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {page.children.map((child: any) => (
                <Link
                  key={child.id}
                  to={`/wiki/${child.slug}`}
                  className="flex items-center gap-3 p-4 bg-gray-800 rounded-lg border border-gray-700 hover:border-gray-600 transition-colors"
                >
                  {child.icon && <span className="text-xl">{child.icon}</span>}
                  <span className="text-white">{child.title}</span>
                </Link>
              ))}
            </div>
          </div>
        )}
      </article>

      {/* Table of Contents */}
      {toc.length > 0 && (
        <aside className="w-64 flex-shrink-0 hidden lg:block">
          <div className="bg-gray-800 rounded-xl border border-gray-700 p-4 sticky top-4">
            <h3 className="text-sm font-semibold text-gray-400 uppercase tracking-wider mb-3">
              On this page
            </h3>
            <nav className="space-y-1">
              {toc.map((item: any, index: number) => (
                <a
                  key={index}
                  href={`#${item.anchor}`}
                  className={`block text-sm text-gray-300 hover:text-white transition-colors ${
                    item.level > 1 ? `pl-${(item.level - 1) * 3}` : ''
                  }`}
                  style={{ paddingLeft: `${(item.level - 1) * 12}px` }}
                >
                  {item.title}
                </a>
              ))}
            </nav>
          </div>
        </aside>
      )}
    </div>
  );
}

// Simple markdown renderer
function MarkdownContent({ content }: { content: string }) {
  // Basic markdown to HTML conversion
  const html = content
    // Code blocks
    .replace(/```(\w*)\n([\s\S]*?)```/g, '<pre class="bg-gray-900 p-4 rounded-lg overflow-x-auto my-4"><code class="text-sm text-gray-300">$2</code></pre>')
    // Inline code
    .replace(/`([^`]+)`/g, '<code class="bg-gray-700 px-1.5 py-0.5 rounded text-sm text-blue-400">$1</code>')
    // Headers with anchors
    .replace(/^######\s+(.+)$/gm, (_, text) => `<h6 id="${slugify(text)}" class="text-sm font-semibold text-white mt-6 mb-2">${text}</h6>`)
    .replace(/^#####\s+(.+)$/gm, (_, text) => `<h5 id="${slugify(text)}" class="text-base font-semibold text-white mt-6 mb-2">${text}</h5>`)
    .replace(/^####\s+(.+)$/gm, (_, text) => `<h4 id="${slugify(text)}" class="text-lg font-semibold text-white mt-6 mb-3">${text}</h4>`)
    .replace(/^###\s+(.+)$/gm, (_, text) => `<h3 id="${slugify(text)}" class="text-xl font-semibold text-white mt-8 mb-3">${text}</h3>`)
    .replace(/^##\s+(.+)$/gm, (_, text) => `<h2 id="${slugify(text)}" class="text-2xl font-bold text-white mt-8 mb-4">${text}</h2>`)
    .replace(/^#\s+(.+)$/gm, (_, text) => `<h1 id="${slugify(text)}" class="text-3xl font-bold text-white mt-8 mb-4">${text}</h1>`)
    // Bold and italic
    .replace(/\*\*\*(.+?)\*\*\*/g, '<strong><em>$1</em></strong>')
    .replace(/\*\*(.+?)\*\*/g, '<strong class="text-white">$1</strong>')
    .replace(/\*(.+?)\*/g, '<em>$1</em>')
    // Links
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2" class="text-blue-400 hover:underline" target="_blank" rel="noopener">$1</a>')
    // Images
    .replace(/!\[([^\]]*)\]\(([^)]+)\)/g, '<img src="$2" alt="$1" class="max-w-full rounded-lg my-4" />')
    // Blockquotes
    .replace(/^>\s+(.+)$/gm, '<blockquote class="border-l-4 border-gray-600 pl-4 my-4 text-gray-400 italic">$1</blockquote>')
    // Unordered lists
    .replace(/^[-*]\s+(.+)$/gm, '<li class="ml-4 text-gray-300">$1</li>')
    // Ordered lists
    .replace(/^\d+\.\s+(.+)$/gm, '<li class="ml-4 text-gray-300 list-decimal">$1</li>')
    // Horizontal rule
    .replace(/^---$/gm, '<hr class="border-gray-700 my-8" />')
    // Paragraphs
    .replace(/^(?!<[a-z]|$)(.+)$/gm, '<p class="text-gray-300 my-4 leading-relaxed">$1</p>');

  return (
    <div
      className="prose prose-invert max-w-none"
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}

function slugify(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^\w\s-]/g, '')
    .replace(/\s+/g, '-');
}
