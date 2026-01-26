import { useState, useEffect } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useParams, useNavigate, Link } from 'react-router-dom';
import toast from 'react-hot-toast';
import { wikiApi } from '../lib/api';

export default function WikiEditor() {
  const { slug } = useParams<{ slug: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const isEditing = !!slug && slug !== 'new';

  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [pageSlug, setPageSlug] = useState('');
  const [excerpt, setExcerpt] = useState('');
  const [icon, setIcon] = useState('');
  const [tags, setTags] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [parentId, setParentId] = useState('');
  const [status, setStatus] = useState<'DRAFT' | 'PUBLISHED'>('DRAFT');
  const [visibility, setVisibility] = useState<'PUBLIC' | 'INTERNAL' | 'PRIVATE'>('INTERNAL');
  const [changeNote, setChangeNote] = useState('');
  const [showPreview, setShowPreview] = useState(false);

  // Fetch existing page if editing
  const { data: pageData, isLoading: pageLoading } = useQuery({
    queryKey: ['wiki-page', slug],
    queryFn: () => wikiApi.getPageBySlug(slug!),
    enabled: isEditing,
  });

  // Fetch categories
  const { data: categoriesData } = useQuery({
    queryKey: ['wiki-categories'],
    queryFn: () => wikiApi.listCategories(),
  });

  // Fetch pages for parent selection
  const { data: pagesData } = useQuery({
    queryKey: ['wiki-pages-all'],
    queryFn: () => wikiApi.listPages({ limit: 100 }),
  });

  const categories = categoriesData?.data?.data || [];
  const pages = pagesData?.data?.data || [];

  // Populate form when editing
  useEffect(() => {
    if (pageData?.data?.data) {
      const page = pageData.data.data;
      setTitle(page.title);
      setContent(page.content);
      setPageSlug(page.slug);
      setExcerpt(page.excerpt || '');
      setIcon(page.icon || '');
      setTags(page.tags?.join(', ') || '');
      setCategoryId(page.category?.id || '');
      setParentId(page.parent?.id || '');
      setStatus(page.status);
      setVisibility(page.visibility);
    }
  }, [pageData]);

  // Create mutation
  const createMutation = useMutation({
    mutationFn: (data: any) => wikiApi.createPage(data),
    onSuccess: (response) => {
      toast.success('Page created successfully');
      queryClient.invalidateQueries({ queryKey: ['wiki-pages'] });
      queryClient.invalidateQueries({ queryKey: ['wiki-tree'] });
      navigate(`/wiki/${response.data.data.slug}`);
    },
    onError: (error: any) => {
      const message = error.response?.data?.error?.message || 'Failed to create page';
      toast.error(message);
    },
  });

  // Update mutation
  const updateMutation = useMutation({
    mutationFn: ({ id, data }: { id: string; data: any }) => wikiApi.updatePage(id, data),
    onSuccess: () => {
      toast.success('Page updated successfully');
      queryClient.invalidateQueries({ queryKey: ['wiki-page', slug] });
      queryClient.invalidateQueries({ queryKey: ['wiki-pages'] });
      queryClient.invalidateQueries({ queryKey: ['wiki-tree'] });
      navigate(`/wiki/${pageSlug || slug}`);
    },
    onError: (error: any) => {
      const message = error.response?.data?.error?.message || 'Failed to update page';
      toast.error(message);
    },
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();

    if (!title.trim()) {
      toast.error('Title is required');
      return;
    }

    if (!content.trim()) {
      toast.error('Content is required');
      return;
    }

    const data = {
      title: title.trim(),
      content: content.trim(),
      slug: pageSlug.trim() || undefined,
      excerpt: excerpt.trim() || undefined,
      icon: icon.trim() || undefined,
      tags: tags ? tags.split(',').map((t) => t.trim()).filter(Boolean) : undefined,
      categoryId: categoryId || undefined,
      parentId: parentId || undefined,
      status,
      visibility,
      changeNote: isEditing && changeNote ? changeNote : undefined,
    };

    if (isEditing) {
      updateMutation.mutate({ id: pageData?.data?.data?.id, data });
    } else {
      createMutation.mutate(data);
    }
  };

  const generateSlug = () => {
    const generatedSlug = title
      .toLowerCase()
      .replace(/[^\w\s-]/g, '')
      .replace(/\s+/g, '-')
      .substring(0, 100);
    setPageSlug(generatedSlug);
  };

  if (isEditing && pageLoading) {
    return (
      <div className="flex items-center justify-center py-12">
        <div className="w-8 h-8 border-2 border-blue-500 border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  const isSaving = createMutation.isPending || updateMutation.isPending;

  return (
    <div className="max-w-5xl mx-auto">
      <div className="flex items-center justify-between mb-6">
        <h1 className="text-2xl font-bold text-white">
          {isEditing ? 'Edit Page' : 'New Page'}
        </h1>
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => setShowPreview(!showPreview)}
            className="px-4 py-2 bg-gray-700 text-white rounded-lg hover:bg-gray-600 transition-colors"
          >
            {showPreview ? 'Edit' : 'Preview'}
          </button>
          <Link
            to={isEditing ? `/wiki/${slug}` : '/wiki'}
            className="px-4 py-2 bg-gray-700 text-white rounded-lg hover:bg-gray-600 transition-colors"
          >
            Cancel
          </Link>
        </div>
      </div>

      {showPreview ? (
        <div className="bg-gray-800 rounded-xl p-6 border border-gray-700">
          <h1 className="text-3xl font-bold text-white mb-4 flex items-center gap-3">
            {icon && <span>{icon}</span>}
            {title || 'Untitled'}
          </h1>
          <PreviewContent content={content} />
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-6">
          {/* Title and Icon */}
          <div className="flex gap-4">
            <div className="w-20">
              <label className="block text-sm font-medium text-gray-300 mb-1">Icon</label>
              <input
                type="text"
                value={icon}
                onChange={(e) => setIcon(e.target.value)}
                placeholder="📄"
                className="w-full bg-gray-800 border border-gray-600 rounded-lg px-3 py-2 text-white text-center text-xl"
              />
            </div>
            <div className="flex-1">
              <label className="block text-sm font-medium text-gray-300 mb-1">Title *</label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                onBlur={() => !pageSlug && generateSlug()}
                placeholder="Page title"
                className="w-full bg-gray-800 border border-gray-600 rounded-lg px-4 py-2 text-white"
                required
              />
            </div>
          </div>

          {/* Slug */}
          <div>
            <label className="block text-sm font-medium text-gray-300 mb-1">
              URL Slug
              <button
                type="button"
                onClick={generateSlug}
                className="ml-2 text-blue-400 hover:text-blue-300 text-xs"
              >
                Generate from title
              </button>
            </label>
            <div className="flex items-center">
              <span className="text-gray-500 bg-gray-700 px-3 py-2 rounded-l-lg border border-r-0 border-gray-600">
                /wiki/
              </span>
              <input
                type="text"
                value={pageSlug}
                onChange={(e) => setPageSlug(e.target.value.toLowerCase().replace(/[^\w-]/g, ''))}
                placeholder="page-slug"
                className="flex-1 bg-gray-800 border border-gray-600 rounded-r-lg px-3 py-2 text-white"
              />
            </div>
          </div>

          {/* Content */}
          <div>
            <label className="block text-sm font-medium text-gray-300 mb-1">Content * (Markdown supported)</label>
            <textarea
              value={content}
              onChange={(e) => setContent(e.target.value)}
              placeholder="Write your page content here using Markdown..."
              rows={20}
              className="w-full bg-gray-800 border border-gray-600 rounded-lg px-4 py-3 text-white font-mono text-sm"
              required
            />
          </div>

          {/* Excerpt */}
          <div>
            <label className="block text-sm font-medium text-gray-300 mb-1">Excerpt</label>
            <textarea
              value={excerpt}
              onChange={(e) => setExcerpt(e.target.value)}
              placeholder="Brief description of the page (auto-generated if empty)"
              rows={2}
              className="w-full bg-gray-800 border border-gray-600 rounded-lg px-4 py-2 text-white"
            />
          </div>

          {/* Tags */}
          <div>
            <label className="block text-sm font-medium text-gray-300 mb-1">Tags</label>
            <input
              type="text"
              value={tags}
              onChange={(e) => setTags(e.target.value)}
              placeholder="tag1, tag2, tag3 (comma separated)"
              className="w-full bg-gray-800 border border-gray-600 rounded-lg px-4 py-2 text-white"
            />
          </div>

          {/* Category and Parent */}
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-gray-300 mb-1">Category</label>
              <select
                value={categoryId}
                onChange={(e) => setCategoryId(e.target.value)}
                className="w-full bg-gray-800 border border-gray-600 rounded-lg px-4 py-2 text-white"
              >
                <option value="">No category</option>
                {categories.map((cat: any) => (
                  <option key={cat.id} value={cat.id}>
                    {cat.icon && `${cat.icon} `}{cat.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-300 mb-1">Parent Page</label>
              <select
                value={parentId}
                onChange={(e) => setParentId(e.target.value)}
                className="w-full bg-gray-800 border border-gray-600 rounded-lg px-4 py-2 text-white"
              >
                <option value="">No parent (root page)</option>
                {pages
                  .filter((p: any) => p.id !== pageData?.data?.data?.id)
                  .map((page: any) => (
                    <option key={page.id} value={page.id}>
                      {page.icon && `${page.icon} `}{page.title}
                    </option>
                  ))}
              </select>
            </div>
          </div>

          {/* Status and Visibility */}
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-gray-300 mb-1">Status</label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as 'DRAFT' | 'PUBLISHED')}
                className="w-full bg-gray-800 border border-gray-600 rounded-lg px-4 py-2 text-white"
              >
                <option value="DRAFT">Draft</option>
                <option value="PUBLISHED">Published</option>
              </select>
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-300 mb-1">Visibility</label>
              <select
                value={visibility}
                onChange={(e) => setVisibility(e.target.value as 'PUBLIC' | 'INTERNAL' | 'PRIVATE')}
                className="w-full bg-gray-800 border border-gray-600 rounded-lg px-4 py-2 text-white"
              >
                <option value="PUBLIC">Public</option>
                <option value="INTERNAL">Internal (Organization)</option>
                <option value="PRIVATE">Private</option>
              </select>
            </div>
          </div>

          {/* Change Note (for edits) */}
          {isEditing && (
            <div>
              <label className="block text-sm font-medium text-gray-300 mb-1">Change Note</label>
              <input
                type="text"
                value={changeNote}
                onChange={(e) => setChangeNote(e.target.value)}
                placeholder="Describe what you changed (optional)"
                className="w-full bg-gray-800 border border-gray-600 rounded-lg px-4 py-2 text-white"
              />
            </div>
          )}

          {/* Actions */}
          <div className="flex items-center justify-end gap-3 pt-4 border-t border-gray-700">
            <Link
              to={isEditing ? `/wiki/${slug}` : '/wiki'}
              className="px-6 py-2 bg-gray-700 text-white rounded-lg hover:bg-gray-600 transition-colors"
            >
              Cancel
            </Link>
            <button
              type="submit"
              disabled={isSaving}
              className="px-6 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors disabled:opacity-50 flex items-center gap-2"
            >
              {isSaving && (
                <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
              )}
              {isEditing ? 'Save Changes' : 'Create Page'}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}

// Preview component
function PreviewContent({ content }: { content: string }) {
  const html = content
    .replace(/```(\w*)\n([\s\S]*?)```/g, '<pre class="bg-gray-900 p-4 rounded-lg overflow-x-auto my-4"><code class="text-sm text-gray-300">$2</code></pre>')
    .replace(/`([^`]+)`/g, '<code class="bg-gray-700 px-1.5 py-0.5 rounded text-sm text-blue-400">$1</code>')
    .replace(/^######\s+(.+)$/gm, '<h6 class="text-sm font-semibold text-white mt-6 mb-2">$1</h6>')
    .replace(/^#####\s+(.+)$/gm, '<h5 class="text-base font-semibold text-white mt-6 mb-2">$1</h5>')
    .replace(/^####\s+(.+)$/gm, '<h4 class="text-lg font-semibold text-white mt-6 mb-3">$1</h4>')
    .replace(/^###\s+(.+)$/gm, '<h3 class="text-xl font-semibold text-white mt-8 mb-3">$1</h3>')
    .replace(/^##\s+(.+)$/gm, '<h2 class="text-2xl font-bold text-white mt-8 mb-4">$1</h2>')
    .replace(/^#\s+(.+)$/gm, '<h1 class="text-3xl font-bold text-white mt-8 mb-4">$1</h1>')
    .replace(/\*\*\*(.+?)\*\*\*/g, '<strong><em>$1</em></strong>')
    .replace(/\*\*(.+?)\*\*/g, '<strong class="text-white">$1</strong>')
    .replace(/\*(.+?)\*/g, '<em>$1</em>')
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2" class="text-blue-400 hover:underline">$1</a>')
    .replace(/!\[([^\]]*)\]\(([^)]+)\)/g, '<img src="$2" alt="$1" class="max-w-full rounded-lg my-4" />')
    .replace(/^>\s+(.+)$/gm, '<blockquote class="border-l-4 border-gray-600 pl-4 my-4 text-gray-400 italic">$1</blockquote>')
    .replace(/^[-*]\s+(.+)$/gm, '<li class="ml-4 text-gray-300">$1</li>')
    .replace(/^\d+\.\s+(.+)$/gm, '<li class="ml-4 text-gray-300 list-decimal">$1</li>')
    .replace(/^---$/gm, '<hr class="border-gray-700 my-8" />')
    .replace(/^(?!<[a-z]|$)(.+)$/gm, '<p class="text-gray-300 my-4 leading-relaxed">$1</p>');

  return (
    <div
      className="prose prose-invert max-w-none"
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}
