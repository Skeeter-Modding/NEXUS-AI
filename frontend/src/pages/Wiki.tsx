import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router-dom';
import { wikiApi } from '../lib/api';

export default function Wiki() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [searchQuery, setSearchQuery] = useState('');

  const status = searchParams.get('status') || 'PUBLISHED';
  const categoryId = searchParams.get('category') || undefined;
  const page = parseInt(searchParams.get('page') || '1');

  const { data: pagesData, isLoading: pagesLoading } = useQuery({
    queryKey: ['wiki-pages', status, categoryId, page],
    queryFn: () => wikiApi.listPages({ status, categoryId, page, limit: 20 }),
  });

  const { data: categoriesData } = useQuery({
    queryKey: ['wiki-categories'],
    queryFn: () => wikiApi.listCategories(),
  });

  const { data: treeData } = useQuery({
    queryKey: ['wiki-tree', status],
    queryFn: () => wikiApi.getPageTree(status),
  });

  const { data: searchResults, isLoading: searchLoading } = useQuery({
    queryKey: ['wiki-search', searchQuery],
    queryFn: () => wikiApi.searchPages(searchQuery),
    enabled: searchQuery.length >= 2,
  });

  const pages = pagesData?.data?.data || [];
  const categories = categoriesData?.data?.data || [];
  const tree = treeData?.data?.data || [];
  const pagination = pagesData?.data?.meta?.pagination;

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
  };

  return (
    <div className="flex gap-6">
      {/* Sidebar */}
      <aside className="w-64 flex-shrink-0">
        <div className="bg-gray-800 rounded-xl border border-gray-700 p-4 sticky top-4">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-lg font-semibold text-white">Wiki</h2>
            <Link
              to="/wiki/new"
              className="p-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors"
              title="New Page"
            >
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
              </svg>
            </Link>
          </div>

          {/* Search */}
          <form onSubmit={handleSearch} className="mb-4">
            <input
              type="text"
              placeholder="Search wiki..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full bg-gray-700 border border-gray-600 rounded-lg px-3 py-2 text-white text-sm placeholder-gray-400"
            />
          </form>

          {/* Status Filter */}
          <div className="mb-4">
            <select
              value={status}
              onChange={(e) => setSearchParams({ status: e.target.value })}
              className="w-full bg-gray-700 border border-gray-600 rounded-lg px-3 py-2 text-white text-sm"
            >
              <option value="PUBLISHED">Published</option>
              <option value="DRAFT">Drafts</option>
              <option value="ARCHIVED">Archived</option>
            </select>
          </div>

          {/* Categories */}
          <div className="mb-4">
            <h3 className="text-sm font-medium text-gray-400 mb-2">Categories</h3>
            <div className="space-y-1">
              <button
                onClick={() => {
                  const params = new URLSearchParams(searchParams);
                  params.delete('category');
                  setSearchParams(params);
                }}
                className={`w-full text-left px-2 py-1.5 rounded text-sm transition-colors ${
                  !categoryId ? 'bg-blue-600/20 text-blue-400' : 'text-gray-300 hover:bg-gray-700'
                }`}
              >
                All Pages
              </button>
              {categories.map((cat: any) => (
                <button
                  key={cat.id}
                  onClick={() => {
                    const params = new URLSearchParams(searchParams);
                    params.set('category', cat.id);
                    setSearchParams(params);
                  }}
                  className={`w-full text-left px-2 py-1.5 rounded text-sm transition-colors flex items-center gap-2 ${
                    categoryId === cat.id ? 'bg-blue-600/20 text-blue-400' : 'text-gray-300 hover:bg-gray-700'
                  }`}
                >
                  {cat.icon && <span>{cat.icon}</span>}
                  <span className="truncate">{cat.name}</span>
                  <span className="text-xs text-gray-500 ml-auto">{cat.pageCount}</span>
                </button>
              ))}
            </div>
          </div>

          {/* Page Tree */}
          <div>
            <h3 className="text-sm font-medium text-gray-400 mb-2">Pages</h3>
            <PageTree pages={tree} />
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 min-w-0">
        <div className="flex items-center justify-between mb-6">
          <h1 className="text-2xl font-bold text-white">
            {categoryId
              ? categories.find((c: any) => c.id === categoryId)?.name || 'Category'
              : 'All Pages'}
          </h1>
          <Link
            to="/wiki/new"
            className="px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors flex items-center gap-2"
          >
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
            </svg>
            New Page
          </Link>
        </div>

        {/* Search Results */}
        {searchQuery.length >= 2 && (
          <div className="mb-6">
            <h2 className="text-lg font-semibold text-white mb-3">
              Search Results for "{searchQuery}"
            </h2>
            {searchLoading ? (
              <div className="text-gray-400">Searching...</div>
            ) : searchResults?.data?.data?.length > 0 ? (
              <div className="space-y-2">
                {(searchResults?.data?.data ?? []).map((result: any) => (
                  <Link
                    key={result.id}
                    to={`/wiki/${result.slug}`}
                    className="block bg-gray-800 rounded-lg p-4 border border-gray-700 hover:border-gray-600 transition-colors"
                  >
                    <div className="flex items-center gap-2 mb-1">
                      {result.icon && <span>{result.icon}</span>}
                      <h3 className="text-white font-medium">{result.title}</h3>
                    </div>
                    {result.excerpt && (
                      <p className="text-sm text-gray-400 line-clamp-2">{result.excerpt}</p>
                    )}
                  </Link>
                ))}
              </div>
            ) : (
              <div className="text-gray-400">No results found</div>
            )}
          </div>
        )}

        {/* Pages List */}
        {pagesLoading ? (
          <div className="flex items-center justify-center py-12">
            <div className="w-8 h-8 border-2 border-blue-500 border-t-transparent rounded-full animate-spin" />
          </div>
        ) : pages.length > 0 ? (
          <div className="space-y-3">
            {pages.map((page: any) => (
              <Link
                key={page.id}
                to={`/wiki/${page.slug}`}
                className="block bg-gray-800 rounded-xl p-5 border border-gray-700 hover:border-gray-600 transition-colors group"
              >
                <div className="flex items-start justify-between gap-4">
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 mb-1">
                      {page.icon && <span className="text-lg">{page.icon}</span>}
                      <h3 className="text-lg font-medium text-white group-hover:text-blue-400 transition-colors truncate">
                        {page.title}
                      </h3>
                      {page.status === 'DRAFT' && (
                        <span className="px-2 py-0.5 bg-yellow-600/20 text-yellow-400 text-xs rounded">
                          Draft
                        </span>
                      )}
                    </div>
                    {page.excerpt && (
                      <p className="text-gray-400 text-sm line-clamp-2 mb-2">{page.excerpt}</p>
                    )}
                    <div className="flex items-center gap-4 text-xs text-gray-500">
                      <span>By {page.author?.firstName || page.author?.email}</span>
                      <span>Updated {new Date(page.updatedAt).toLocaleDateString()}</span>
                      <span>{page.viewCount} views</span>
                      {page.childrenCount > 0 && (
                        <span>{page.childrenCount} subpages</span>
                      )}
                    </div>
                  </div>
                  {page.tags?.length > 0 && (
                    <div className="flex flex-wrap gap-1 justify-end">
                      {page.tags.slice(0, 3).map((tag: string) => (
                        <span
                          key={tag}
                          className="px-2 py-0.5 bg-gray-700 text-gray-300 text-xs rounded"
                        >
                          {tag}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </Link>
            ))}
          </div>
        ) : (
          <div className="text-center py-12">
            <div className="text-gray-400 mb-4">No pages found</div>
            <Link
              to="/wiki/new"
              className="inline-flex items-center gap-2 px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors"
            >
              Create your first page
            </Link>
          </div>
        )}

        {/* Pagination */}
        {pagination && pagination.totalPages > 1 && (
          <div className="flex items-center justify-center gap-2 mt-6">
            <button
              onClick={() => {
                const params = new URLSearchParams(searchParams);
                params.set('page', String(page - 1));
                setSearchParams(params);
              }}
              disabled={page <= 1}
              className="px-3 py-1.5 bg-gray-700 text-white rounded disabled:opacity-50 disabled:cursor-not-allowed"
            >
              Previous
            </button>
            <span className="text-gray-400">
              Page {page} of {pagination.totalPages}
            </span>
            <button
              onClick={() => {
                const params = new URLSearchParams(searchParams);
                params.set('page', String(page + 1));
                setSearchParams(params);
              }}
              disabled={page >= pagination.totalPages}
              className="px-3 py-1.5 bg-gray-700 text-white rounded disabled:opacity-50 disabled:cursor-not-allowed"
            >
              Next
            </button>
          </div>
        )}
      </main>
    </div>
  );
}

function PageTree({ pages, level = 0 }: { pages: any[]; level?: number }) {
  if (!pages.length) return null;

  return (
    <div className={`space-y-0.5 ${level > 0 ? 'ml-3 border-l border-gray-700 pl-2' : ''}`}>
      {pages.map((page) => (
        <div key={page.id}>
          <Link
            to={`/wiki/${page.slug}`}
            className="flex items-center gap-1.5 px-2 py-1 text-sm text-gray-300 hover:text-white hover:bg-gray-700 rounded transition-colors"
          >
            {page.icon && <span className="text-xs">{page.icon}</span>}
            <span className="truncate">{page.title}</span>
          </Link>
          {page.children?.length > 0 && (
            <PageTree pages={page.children} level={level + 1} />
          )}
        </div>
      ))}
    </div>
  );
}
