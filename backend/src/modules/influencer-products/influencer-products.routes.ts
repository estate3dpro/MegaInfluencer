import type { FastifyPluginAsync } from 'fastify';
import { randomBytes } from 'node:crypto';
import { requireRole } from '../../shared/auth/authorization.js';
import { getAssignedProductIds } from '../product-assignments/product-assignments.service.js';
import { getFrontendBaseUrl } from '../../shared/helpers/frontend-url.js';
import { buildDirectStoreUrl } from '../../shared/helpers/affiliate-url.js';
import { config } from '../../config/env.js';

const inrFormat = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: 2, maximumFractionDigits: 2 });

function formatCurrency(amount: number): string {
  return inrFormat.format(amount);
}

function activeLinkWhere(creatorId: string) {
  return {
    creatorId,
    status: 'ACTIVE',
    instagramAutomation: null,
    OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
  };
}

function affiliateSlug() {
  return randomBytes(9).toString('base64url');
}

export const influencerProductsRoutes: FastifyPluginAsync = async (app) => {
  const prisma = app.prisma as any;

  app.get('/influencer/products', async (request) => {
    const actor = requireRole(request, ['INFLUENCER']);
    const query = request.query as { search?: string; storeSlug?: string; campaignId?: string };
    const baseUrl = getFrontendBaseUrl(request);
    const user = await prisma.user.findUnique({
      where: { id: actor.userId },
      select: { creatorCode: true },
    });

    // Campaign links resolve their product from the campaign itself. This
    // also supports accepted campaigns created before product assignments.
    if (query.campaignId) {
      const campaign = await prisma.campaign.findFirst({
        where: {
          id: query.campaignId,
          deletedAt: null,
          productId: { not: null },
          OR: [
            { assignments: { some: { influencerId: actor.userId, status: 'ASSIGNED' } } },
            { applications: { some: { influencerId: actor.userId, status: 'ACCEPTED' } } },
          ],
        },
        include: {
          organization: { select: { id: true, name: true, slug: true, shopDomain: true, storefrontDomain: true } },
          product: {
            include: {
              affiliateLinks: {
                where: activeLinkWhere(actor.userId),
                include: { _count: { select: { clicks: true, commissions: true } } },
              },
            },
          },
        },
      });

      if (!campaign?.product) return { products: [], stores: [] };

      const product = campaign.product;
      // Campaigns guarantee creators can share the selected product. This
      // backfills older accepted campaigns that were created before links
      // were generated during assignment.
      const compType = (campaign.compensationType ?? 'FIXED').toUpperCase();
      let userLink = product.affiliateLinks?.[0];
      if (!userLink && (compType === 'COMMISSION' || compType === 'HYBRID')) {
        userLink = await prisma.affiliateLink.create({
          data: {
            organizationId: campaign.organization.id,
            creatorId: actor.userId,
            productId: product.id,
            targetType: 'PRODUCT',
            destinationPath: product.handle ? `/products/${product.handle}` : '/',
            commissionRate: compType === 'HYBRID' ? 5 : 10,
            slug: affiliateSlug(),
          },
          include: { _count: { select: { clicks: true, commissions: true } } },
        });
      }
      const price = Number(product.price || 0);
      const campaignDirectUrl = userLink
        ? buildDirectStoreUrl({
            shopDomain: campaign.organization.storefrontDomain ?? campaign.organization.shopDomain,
            destinationPath: product.handle ? `/products/${product.handle}` : '/',
            slug: userLink.slug,
            creatorCode: user?.creatorCode,
          })
        : null;

      return {
        products: [{
          id: product.id,
          name: product.title,
          store: campaign.organization.name,
          storeSlug: campaign.organization.slug || campaign.organization.id,
          shopDomain: campaign.organization.storefrontDomain ?? campaign.organization.shopDomain ?? null,
          price: price > 0 ? formatCurrency(price) : (product.price ? `₹${product.price}` : '₹0.00'),
          orders: userLink?._count?.commissions ?? 0,
          tone: 'bg-primary/10 text-primary',
          imageUrl: product.imageUrl ?? null,
          handle: product.handle ?? null,
          affiliateSlug: userLink?.slug ?? null,
          affiliateUrl: userLink ? `${baseUrl}/r/${userLink.slug}` : null,
          affiliateDirectUrl: campaignDirectUrl,
        }],
        stores: [{ id: campaign.organization.id, name: campaign.organization.name, slug: campaign.organization.slug || campaign.organization.id }],
      };
    }

    // 1. Fetch assigned organizations only
    const assignments = await prisma.storeInfluencerAssignment.findMany({
      where: { influencerId: actor.userId },
      include: {
        organization: { select: { id: true, name: true, slug: true } },
      },
    });

    let stores = assignments.map((a: any) => a.organization).filter(Boolean);

    if (!stores.length) {
      const creatorLinks = await prisma.affiliateLink.findMany({
        where: { creatorId: actor.userId },
        select: {
          organization: { select: { id: true, name: true, slug: true } },
        },
        distinct: ['organizationId'],
      });
      stores = creatorLinks.map((l: any) => l.organization).filter(Boolean);
    }

    const orgIds = stores.map((s: any) => s.id).filter(Boolean);

    if (orgIds.length === 0) {
      return {
        products: [],
        stores: [],
      };
    }

    // 2. Fetch products for assigned organizations strictly checking product assignments
    const assignedProductIds = await getAssignedProductIds(prisma, actor.userId);

    // If the store admin has not assigned any specific products to this creator yet, return empty list
    if (assignedProductIds.length === 0) {
      return {
        products: [],
        stores: stores.map((s: any) => ({ id: s.id, name: s.name, slug: s.slug || s.id })),
      };
    }

    let whereClause: any = {
      organizationId: { in: orgIds },
      id: { in: assignedProductIds },
    };

    if (query.storeSlug && query.storeSlug !== 'all') {
      const selectedOrg = stores.find((s: any) => s.slug === query.storeSlug || s.id === query.storeSlug);
      if (selectedOrg) {
        whereClause.organizationId = selectedOrg.id;
      }
    }

    if (query.search) {
      whereClause.title = { contains: query.search, mode: 'insensitive' };
    }

    const dbProducts = await prisma.shopifyProduct.findMany({
      where: whereClause,
      include: {
        organization: { select: { name: true, slug: true, shopDomain: true, storefrontDomain: true } },
        affiliateLinks: {
          where: activeLinkWhere(actor.userId),
          include: {
            _count: { select: { clicks: true, commissions: true } },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });

    const tones = [
      'bg-violet-100 text-violet-600',
      'bg-rose-100 text-rose-600',
      'bg-teal-100 text-teal-600',
      'bg-amber-100 text-amber-600',
      'bg-indigo-100 text-indigo-600',
      'bg-emerald-100 text-emerald-600',
    ];

    const products = dbProducts.map((p: any, idx: number) => {
      const userLink = p.affiliateLinks?.[0];
      const ordersCount = userLink?._count?.commissions ?? 0;
      const numPrice = Number(p.price || 0);
      const productDirectUrl = userLink
        ? buildDirectStoreUrl({
            shopDomain: p.organization?.storefrontDomain ?? p.organization?.shopDomain,
            destinationPath: p.handle ? `/products/${p.handle}` : '/',
            slug: userLink.slug,
            creatorCode: user?.creatorCode,
          })
        : null;

      return {
        id: p.id,
        name: p.title,
        store: p.organization?.name || 'Brand Store',
        storeSlug: p.organization?.slug || 'store',
        shopDomain: p.organization?.storefrontDomain ?? p.organization?.shopDomain ?? null,
        price: numPrice > 0 ? formatCurrency(numPrice) : (p.price ? `₹${p.price}` : '₹0.00'),
        orders: ordersCount,
        tone: tones[idx % tones.length],
        imageUrl: p.imageUrl ?? null,
        handle: p.handle ?? null,
        affiliateSlug: userLink?.slug ?? null,
        affiliateUrl: userLink ? `${baseUrl}/r/${userLink.slug}` : null,
        affiliateDirectUrl: productDirectUrl,
      };
    });

    return {
      products,
      stores: stores.map((s: any) => ({ id: s.id, name: s.name, slug: s.slug || s.id })),
    };
  });
};
