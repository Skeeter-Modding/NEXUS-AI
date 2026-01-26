import { prisma } from '../../database/client.js';
import { WikiStatus, WikiVisibility } from '@prisma/client';

export interface CreatePageInput {
  title: string;
  content: string;
  slug?: string;
  excerpt?: string;
  parentId?: string;
  categoryId?: string;
  tags?: string[];
  icon?: string;
  coverImage?: string;
  status?: WikiStatus;
  visibility?: WikiVisibility;
}

export interface UpdatePageInput {
  title?: string;
  content?: string;
  slug?: string;
  excerpt?: string;
  parentId?: string | null;
  categoryId?: string | null;
  tags?: string[];
  icon?: string | null;
  coverImage?: string | null;
  status?: WikiStatus;
  visibility?: WikiVisibility;
  changeNote?: string;
}

export interface PageFilters {
  status?: WikiStatus;
  visibility?: WikiVisibility;
  categoryId?: string;
  tags?: string[];
  search?: string;
  parentId?: string | null;
}

/**
 * Wiki Service - handles all wiki-related business logic
 */
export class WikiService {
  /**
   * Generate a URL-safe slug from title
   */
  generateSlug(title: string): string {
    return title
      .toLowerCase()
      .replace(/[^\w\s-]/g, '') // Remove special chars
      .replace(/\s+/g, '-') // Replace spaces with dashes
      .replace(/-+/g, '-') // Replace multiple dashes
      .trim()
      .substring(0, 100);
  }

  /**
   * Generate table of contents from markdown content
   */
  generateTableOfContents(content: string): { level: number; title: string; anchor: string }[] {
    const headingRegex = /^(#{1,6})\s+(.+)$/gm;
    const toc: { level: number; title: string; anchor: string }[] = [];
    let match;

    while ((match = headingRegex.exec(content)) !== null) {
      const level = match[1].length;
      const title = match[2].trim();
      const anchor = title
        .toLowerCase()
        .replace(/[^\w\s-]/g, '')
        .replace(/\s+/g, '-');

      toc.push({ level, title, anchor });
    }

    return toc;
  }

  /**
   * Create a new wiki page
   */
  async createPage(
    organizationId: string,
    authorId: string,
    input: CreatePageInput
  ) {
    const slug = input.slug || this.generateSlug(input.title);

    // Check if slug exists
    const existingPage = await prisma.wikiPage.findUnique({
      where: {
        organizationId_slug: { organizationId, slug }
      }
    });

    if (existingPage) {
      throw new Error('A page with this slug already exists');
    }

    const tableOfContents = this.generateTableOfContents(input.content);

    const page = await prisma.wikiPage.create({
      data: {
        organizationId,
        authorId,
        title: input.title,
        slug,
        content: input.content,
        excerpt: input.excerpt || this.generateExcerpt(input.content),
        parentId: input.parentId,
        categoryId: input.categoryId,
        tags: input.tags || [],
        icon: input.icon,
        coverImage: input.coverImage,
        status: input.status || 'DRAFT',
        visibility: input.visibility || 'INTERNAL',
        tableOfContents,
        publishedAt: input.status === 'PUBLISHED' ? new Date() : null,
      },
      include: {
        author: {
          select: { id: true, email: true, firstName: true, lastName: true }
        },
        category: true,
        parent: {
          select: { id: true, title: true, slug: true }
        }
      }
    });

    // Create initial revision
    await prisma.wikiRevision.create({
      data: {
        pageId: page.id,
        title: page.title,
        content: page.content,
        version: 1,
        authorId,
        changeNote: 'Initial version'
      }
    });

    return page;
  }

  /**
   * Update a wiki page
   */
  async updatePage(
    pageId: string,
    editorId: string,
    input: UpdatePageInput
  ) {
    const existingPage = await prisma.wikiPage.findUnique({
      where: { id: pageId },
      include: {
        revisions: {
          orderBy: { version: 'desc' },
          take: 1
        }
      }
    });

    if (!existingPage) {
      throw new Error('Page not found');
    }

    // Check slug uniqueness if changing
    if (input.slug && input.slug !== existingPage.slug) {
      const slugExists = await prisma.wikiPage.findUnique({
        where: {
          organizationId_slug: {
            organizationId: existingPage.organizationId,
            slug: input.slug
          }
        }
      });

      if (slugExists) {
        throw new Error('A page with this slug already exists');
      }
    }

    const newContent = input.content ?? existingPage.content;
    const newTitle = input.title ?? existingPage.title;
    const tableOfContents = input.content
      ? this.generateTableOfContents(newContent)
      : existingPage.tableOfContents;

    // Determine if we need a new revision
    const contentChanged = input.content && input.content !== existingPage.content;
    const titleChanged = input.title && input.title !== existingPage.title;
    const needsRevision = contentChanged || titleChanged;

    const currentVersion = existingPage.revisions[0]?.version || 0;

    const page = await prisma.wikiPage.update({
      where: { id: pageId },
      data: {
        title: newTitle,
        slug: input.slug,
        content: newContent,
        excerpt: input.excerpt ?? (input.content ? this.generateExcerpt(newContent) : undefined),
        parentId: input.parentId,
        categoryId: input.categoryId,
        tags: input.tags,
        icon: input.icon,
        coverImage: input.coverImage,
        status: input.status,
        visibility: input.visibility,
        tableOfContents,
        lastEditedById: editorId,
        publishedAt: input.status === 'PUBLISHED' && !existingPage.publishedAt
          ? new Date()
          : undefined,
      },
      include: {
        author: {
          select: { id: true, email: true, firstName: true, lastName: true }
        },
        lastEditedBy: {
          select: { id: true, email: true, firstName: true, lastName: true }
        },
        category: true,
        parent: {
          select: { id: true, title: true, slug: true }
        }
      }
    });

    // Create revision if content changed
    if (needsRevision) {
      await prisma.wikiRevision.create({
        data: {
          pageId: page.id,
          title: newTitle,
          content: newContent,
          version: currentVersion + 1,
          authorId: editorId,
          changeNote: input.changeNote
        }
      });
    }

    return page;
  }

  /**
   * Get a page by slug
   */
  async getPageBySlug(organizationId: string, slug: string, incrementView = false) {
    const page = await prisma.wikiPage.findUnique({
      where: {
        organizationId_slug: { organizationId, slug }
      },
      include: {
        author: {
          select: { id: true, email: true, firstName: true, lastName: true }
        },
        lastEditedBy: {
          select: { id: true, email: true, firstName: true, lastName: true }
        },
        category: true,
        parent: {
          select: { id: true, title: true, slug: true }
        },
        children: {
          where: { status: 'PUBLISHED' },
          select: { id: true, title: true, slug: true, icon: true },
          orderBy: { title: 'asc' }
        }
      }
    });

    if (page && incrementView) {
      await prisma.wikiPage.update({
        where: { id: page.id },
        data: { viewCount: { increment: 1 } }
      });
    }

    return page;
  }

  /**
   * Get a page by ID
   */
  async getPageById(pageId: string) {
    return prisma.wikiPage.findUnique({
      where: { id: pageId },
      include: {
        author: {
          select: { id: true, email: true, firstName: true, lastName: true }
        },
        lastEditedBy: {
          select: { id: true, email: true, firstName: true, lastName: true }
        },
        category: true,
        parent: {
          select: { id: true, title: true, slug: true }
        },
        children: {
          select: { id: true, title: true, slug: true, icon: true },
          orderBy: { title: 'asc' }
        }
      }
    });
  }

  /**
   * List pages with filters
   */
  async listPages(
    organizationId: string,
    filters: PageFilters = {},
    page = 1,
    limit = 20
  ) {
    const where: any = {
      organizationId,
      ...(filters.status && { status: filters.status }),
      ...(filters.visibility && { visibility: filters.visibility }),
      ...(filters.categoryId && { categoryId: filters.categoryId }),
      ...(filters.parentId !== undefined && { parentId: filters.parentId }),
      ...(filters.tags?.length && { tags: { hasSome: filters.tags } }),
      ...(filters.search && {
        OR: [
          { title: { contains: filters.search, mode: 'insensitive' } },
          { content: { contains: filters.search, mode: 'insensitive' } },
          { tags: { hasSome: [filters.search] } }
        ]
      })
    };

    const [pages, total] = await Promise.all([
      prisma.wikiPage.findMany({
        where,
        skip: (page - 1) * limit,
        take: limit,
        orderBy: { updatedAt: 'desc' },
        include: {
          author: {
            select: { id: true, email: true, firstName: true, lastName: true }
          },
          category: true,
          _count: {
            select: { children: true }
          }
        }
      }),
      prisma.wikiPage.count({ where })
    ]);

    return { pages, total };
  }

  /**
   * Get page tree structure
   */
  async getPageTree(organizationId: string, status?: WikiStatus) {
    const pages = await prisma.wikiPage.findMany({
      where: {
        organizationId,
        ...(status && { status })
      },
      select: {
        id: true,
        title: true,
        slug: true,
        icon: true,
        parentId: true,
        status: true,
        categoryId: true
      },
      orderBy: { title: 'asc' }
    });

    // Build tree structure
    const pageMap = new Map(pages.map(p => [p.id, { ...p, children: [] as any[] }]));
    const tree: any[] = [];

    pages.forEach(page => {
      const node = pageMap.get(page.id)!;
      if (page.parentId && pageMap.has(page.parentId)) {
        pageMap.get(page.parentId)!.children.push(node);
      } else {
        tree.push(node);
      }
    });

    return tree;
  }

  /**
   * Delete a page
   */
  async deletePage(pageId: string) {
    return prisma.wikiPage.delete({
      where: { id: pageId }
    });
  }

  /**
   * Get page revisions
   */
  async getRevisions(pageId: string, page = 1, limit = 20) {
    const [revisions, total] = await Promise.all([
      prisma.wikiRevision.findMany({
        where: { pageId },
        skip: (page - 1) * limit,
        take: limit,
        orderBy: { version: 'desc' },
        include: {
          author: {
            select: { id: true, email: true, firstName: true, lastName: true }
          }
        }
      }),
      prisma.wikiRevision.count({ where: { pageId } })
    ]);

    return { revisions, total };
  }

  /**
   * Restore a revision
   */
  async restoreRevision(pageId: string, revisionId: string, editorId: string) {
    const revision = await prisma.wikiRevision.findUnique({
      where: { id: revisionId }
    });

    if (!revision || revision.pageId !== pageId) {
      throw new Error('Revision not found');
    }

    return this.updatePage(pageId, editorId, {
      title: revision.title,
      content: revision.content,
      changeNote: `Restored from version ${revision.version}`
    });
  }

  /**
   * Generate excerpt from content
   */
  private generateExcerpt(content: string, maxLength = 200): string {
    // Remove markdown syntax
    const plainText = content
      .replace(/#{1,6}\s/g, '')
      .replace(/\*\*|__/g, '')
      .replace(/\*|_/g, '')
      .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
      .replace(/!\[([^\]]*)\]\([^)]+\)/g, '')
      .replace(/```[\s\S]*?```/g, '')
      .replace(/`[^`]+`/g, '')
      .replace(/\n+/g, ' ')
      .trim();

    if (plainText.length <= maxLength) {
      return plainText;
    }

    return plainText.substring(0, maxLength).trim() + '...';
  }

  // ============================================
  // CATEGORY OPERATIONS
  // ============================================

  /**
   * Create a category
   */
  async createCategory(
    organizationId: string,
    data: { name: string; slug?: string; description?: string; icon?: string; color?: string }
  ) {
    const slug = data.slug || this.generateSlug(data.name);

    return prisma.wikiCategory.create({
      data: {
        organizationId,
        name: data.name,
        slug,
        description: data.description,
        icon: data.icon,
        color: data.color
      }
    });
  }

  /**
   * Update a category
   */
  async updateCategory(
    categoryId: string,
    data: { name?: string; slug?: string; description?: string; icon?: string; color?: string; sortOrder?: number }
  ) {
    return prisma.wikiCategory.update({
      where: { id: categoryId },
      data
    });
  }

  /**
   * Delete a category
   */
  async deleteCategory(categoryId: string) {
    // Remove category from pages first
    await prisma.wikiPage.updateMany({
      where: { categoryId },
      data: { categoryId: null }
    });

    return prisma.wikiCategory.delete({
      where: { id: categoryId }
    });
  }

  /**
   * List categories
   */
  async listCategories(organizationId: string) {
    return prisma.wikiCategory.findMany({
      where: { organizationId },
      orderBy: { sortOrder: 'asc' },
      include: {
        _count: {
          select: { pages: true }
        }
      }
    });
  }

  /**
   * Search pages
   */
  async searchPages(organizationId: string, query: string, limit = 20) {
    return prisma.wikiPage.findMany({
      where: {
        organizationId,
        status: 'PUBLISHED',
        OR: [
          { title: { contains: query, mode: 'insensitive' } },
          { content: { contains: query, mode: 'insensitive' } },
          { tags: { hasSome: [query] } }
        ]
      },
      take: limit,
      orderBy: { viewCount: 'desc' },
      select: {
        id: true,
        title: true,
        slug: true,
        excerpt: true,
        tags: true,
        icon: true,
        category: {
          select: { name: true, slug: true, color: true }
        }
      }
    });
  }
}

export const wikiService = new WikiService();
