import { authGuard } from '@api/guards/auth.guard';
import { prismaRepository } from '@api/server.module';
import { publicCompanyBrand } from '@api/services/public-company-brand.service';
import { Router } from 'express';
import sharp from 'sharp';

const categories = new Set(['agenda', 'lembrete', 'aviso', 'noticia', 'servico', 'faq', 'video', 'informacao']);
const error = (message: string) => ({ error: message });
const clean = (value: unknown, max: number): string | null =>
  typeof value === 'string' && value.trim().length <= max ? value.trim() : null;
function url(value: unknown): string | null {
  const text = clean(value ?? '', 2048);
  if (text === null) throw new Error('Link inválido');
  if (!text) return null;
  const parsed = new URL(text);
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password) throw new Error('Use um link HTTPS válido');
  return parsed.href.length <= 2048
    ? parsed.href
    : (() => {
        throw new Error('Link muito longo');
      })();
}
function youtubeId(value: unknown): string | null {
  const input = clean(value ?? '', 2048);
  if (input === null) throw new Error('Link do YouTube inválido');
  if (!input) return null;
  const parsed = new URL(input);
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.port)
    throw new Error('Link do YouTube inválido');
  const path = parsed.pathname.split('/').filter(Boolean);
  let id: string | null = null;
  if (parsed.hostname === 'youtu.be') id = path[0];
  else if (['youtube.com', 'www.youtube.com', 'm.youtube.com'].includes(parsed.hostname)) {
    id =
      path[0] === 'watch'
        ? parsed.searchParams.get('v')
        : ['shorts', 'live', 'embed'].includes(path[0])
          ? path[1]
          : null;
  }
  if (!id || !/^[A-Za-z0-9_-]{11}$/.test(id)) throw new Error('Informe um vídeo válido do YouTube');
  return id;
}
async function uploadedImage(value: unknown): Promise<Uint8Array<ArrayBuffer> | null | undefined> {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (
    typeof value !== 'string' ||
    value.length > 4 * Math.ceil((100 * 1024 * 1024) / 3) + 8 ||
    !/^[A-Za-z0-9+/]+={0,2}$/.test(value)
  )
    throw new Error('Imagem inválida ou maior que 100 MB');
  const bytes = Buffer.from(value, 'base64');
  if (bytes.length > 100 * 1024 * 1024) throw new Error('Imagem maior que 100 MB');
  const image = sharp(bytes, { limitInputPixels: 25_000_000, failOn: 'error' });
  const metadata = await image.metadata();
  if (!['jpeg', 'png', 'webp'].includes(metadata.format || '')) throw new Error('Use uma imagem JPEG, PNG ou WebP');
  const optimized = await image
    .rotate()
    .resize(1600, 1600, { fit: 'inside', withoutEnlargement: true })
    .webp({ quality: 82 })
    .toBuffer();
  const output = new Uint8Array(new ArrayBuffer(optimized.byteLength));
  output.set(optimized);
  return output;
}
function optionalText(value: unknown, max: number) {
  const result = clean(value ?? '', max);
  if (result === null) throw new Error('Campo de personalização inválido');
  return result;
}
function appearanceData(value: unknown) {
  const raw = (value ?? {}) as Record<string, unknown>;
  const color = optionalText(raw.color, 7) || '#166534';
  const contact = optionalText(raw.contact, 20).replace(/\D/g, '');
  if (!/^#[0-9a-fA-F]{6}$/.test(color) || (contact && !/^\d{10,15}$/.test(contact)))
    throw new Error('Cor ou número de WhatsApp inválido');
  return {
    color,
    contact,
    eyebrow: optionalText(raw.eyebrow, 100),
    heroTitle: optionalText(raw.heroTitle, 160),
    heroImage: url(raw.heroImage),
    logo: url(raw.logo),
    cta: optionalText(raw.cta, 40),
    greeting: optionalText(raw.greeting, 500),
    footer: optionalText(raw.footer, 1000),
    address: optionalText(raw.address, 250),
    website: url(raw.website),
  };
}
function presentationData(value: unknown) {
  const raw = (value ?? {}) as Record<string, unknown>;
  const layout = optionalText(raw.layout, 20) || 'auto';
  if (!['auto', 'compact', 'wide', 'feature'].includes(layout)) throw new Error('Formato do card inválido');
  return {
    layout,
    buttonLabel: optionalText(raw.buttonLabel, 40),
    contactMessage: optionalText(raw.contactMessage, 500),
    contactEnabled: raw.contactEnabled !== false,
  };
}
function cardData(body: Record<string, unknown>) {
  const title = clean(body.title, 160);
  const description = clean(body.description, 10000);
  const category = clean(body.category, 20);
  const eventDate = clean(body.eventDate ?? '', 16);
  const location = clean(body.location ?? '', 200);
  const position = body.position;
  if (
    !title ||
    !description ||
    !category ||
    !categories.has(category) ||
    eventDate === null ||
    (eventDate && !/^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?$/.test(eventDate)) ||
    location === null ||
    typeof body.published !== 'boolean' ||
    typeof position !== 'number' ||
    !Number.isInteger(position) ||
    position < 0 ||
    position > 100000
  ) {
    throw new Error('Confira os campos do card');
  }
  return {
    title,
    description,
    category,
    eventDate: eventDate || null,
    location: location || null,
    presentation: presentationData(body.presentation),
    imageUrl: url(body.imageUrl),
    youtubeId: youtubeId(body.youtubeUrl),
    linkUrl: url(body.linkUrl),
    published: body.published,
    position,
  };
}
const cardSelect = {
  id: true,
  title: true,
  description: true,
  category: true,
  eventDate: true,
  location: true,
  imageUrl: true,
  linkUrl: true,
  youtubeId: true,
  presentation: true,
  published: true,
  position: true,
  image: { select: { cardId: true } },
} as const;
const orderBy = [{ position: 'asc' as const }, { createdAt: 'desc' as const }, { id: 'asc' as const }];
export class PortalRouter {
  public readonly router = Router();
  constructor() {
    this.router.get('/public/:portalId/branding/:kind', async (req, res) => {
      if (!['logo', 'hero'].includes(req.params.kind)) return res.status(404).end();
      const image = await prismaRepository.portalBrandImage.findFirst({
        where: { kind: req.params.kind, portal: { published: true, Instance: { name: req.params.portalId } } },
        select: { bytes: true },
      });
      if (!image) return res.status(404).end();
      return res
        .set('Cache-Control', 'no-store')
        .set('X-Content-Type-Options', 'nosniff')
        .type('image/webp')
        .send(Buffer.from(image.bytes));
    });
    this.router.get('/:instanceName/branding/:kind', authGuard.apikey, async (req, res) => {
      if (!['logo', 'hero'].includes(req.params.kind)) return res.status(404).end();
      const image = await prismaRepository.portalBrandImage.findFirst({
        where: { kind: req.params.kind, portal: { Instance: { name: req.params.instanceName } } },
        select: { bytes: true },
      });
      if (!image) return res.status(404).end();
      return res
        .set('Cache-Control', 'no-store')
        .set('X-Content-Type-Options', 'nosniff')
        .type('image/webp')
        .send(Buffer.from(image.bytes));
    });
    this.router.get('/public/:portalId/images/:cardId', async (req, res) => {
      const image = await prismaRepository.portalCardImage.findFirst({
        where: {
          cardId: req.params.cardId,
          card: { published: true, portal: { published: true, Instance: { name: req.params.portalId } } },
        },
        select: { bytes: true },
      });
      if (!image) return res.status(404).end();
      res.set('Cache-Control', 'no-store').set('X-Content-Type-Options', 'nosniff');
      return res.type('image/webp').send(Buffer.from(image.bytes));
    });
    this.router.get('/:instanceName/images/:cardId', authGuard.apikey, async (req, res) => {
      const image = await prismaRepository.portalCardImage.findFirst({
        where: { cardId: req.params.cardId, card: { portal: { Instance: { name: req.params.instanceName } } } },
        select: { bytes: true },
      });
      if (!image) return res.status(404).end();
      res.set('Cache-Control', 'no-store').set('X-Content-Type-Options', 'nosniff');
      return res.type('image/webp').send(Buffer.from(image.bytes));
    });
    this.router.get('/public/:portalId', async (req, res) => {
      const portal = await prismaRepository.contentPortal.findFirst({
        where: { Instance: { name: req.params.portalId }, published: true },
        select: {
          instanceId: true,
          title: true,
          description: true,
          appearance: true,
          branding: { select: { kind: true } },
          cards: {
            where: { published: true },
            orderBy,
            select: cardSelect,
          },
        },
      });
      res.set('Cache-Control', 'no-store');
      if (!portal) return res.status(404).json(error('Portal indisponível'));
      const { instanceId, ...publicPortal } = portal;
      return res.json({ ...publicPortal, companyBrand: await publicCompanyBrand(prismaRepository, instanceId) });
    });
    this.router.get('/:instanceName', authGuard.apikey, async (req, res) => {
      const instance = await prismaRepository.instance.findUnique({
        where: { name: req.params.instanceName },
        select: { id: true },
      });
      if (!instance) return res.status(404).json(error('Instância não encontrada'));
      const portal = await prismaRepository.contentPortal.findUnique({
        where: { instanceId: instance.id },
        include: { branding: { select: { kind: true } }, cards: { orderBy, select: cardSelect } },
      });
      return res.json(
        portal ? { ...portal, companyBrand: await publicCompanyBrand(prismaRepository, instance.id) } : null,
      );
    });
    this.router.put('/:instanceName', authGuard.apikey, async (req, res) => {
      const instance = await prismaRepository.instance.findUnique({
        where: { name: req.params.instanceName },
        select: { id: true },
      });
      if (!instance) return res.status(404).json(error('Instância não encontrada'));
      const title = clean(req.body?.title, 160);
      const description = clean(req.body?.description ?? '', 1000);
      if (!title || description === null || typeof req.body?.published !== 'boolean')
        return res.status(400).json(error('Confira os dados do portal'));
      let appearance: ReturnType<typeof appearanceData>;
      let logo: Awaited<ReturnType<typeof uploadedImage>>;
      let hero: Awaited<ReturnType<typeof uploadedImage>>;
      try {
        appearance = appearanceData(req.body?.appearance);
        logo = await uploadedImage(req.body?.logoUpload);
        hero = await uploadedImage(req.body?.heroUpload);
        if (logo) appearance.logo = null;
        if (hero) appearance.heroImage = null;
      } catch (cause) {
        return res.status(400).json(error(cause instanceof Error ? cause.message : 'Personalização inválida'));
      }
      const data = { title, description, appearance, published: req.body.published as boolean };
      const result = await prismaRepository.$transaction(async (tx) => {
        const portal = await tx.contentPortal.upsert({
          where: { instanceId: instance.id },
          create: { ...data, instanceId: instance.id },
          update: data,
          select: { id: true },
        });
        for (const [kind, bytes] of [
          ['logo', logo],
          ['hero', hero],
        ] as const) {
          if (bytes === undefined) continue;
          if (bytes === null) await tx.portalBrandImage.deleteMany({ where: { portalId: portal.id, kind } });
          else
            await tx.portalBrandImage.upsert({
              where: { portalId_kind: { portalId: portal.id, kind } },
              create: { portalId: portal.id, kind, bytes },
              update: { bytes },
            });
        }
        return tx.contentPortal.findUnique({
          where: { id: portal.id },
          include: { branding: { select: { kind: true } }, cards: { orderBy, select: cardSelect } },
        });
      });
      return res.json(result);
    });
    this.router.post('/:instanceName/cards', authGuard.apikey, async (req, res) => {
      const portal = await prismaRepository.contentPortal.findFirst({
        where: { Instance: { name: req.params.instanceName } },
        select: { id: true },
      });
      if (!portal) return res.status(404).json(error('Configure o portal primeiro'));
      let data: ReturnType<typeof cardData>;
      let image: Awaited<ReturnType<typeof uploadedImage>>;
      try {
        data = cardData(req.body ?? {});
        image = await uploadedImage(req.body?.imageUpload);
      } catch (cause) {
        return res.status(400).json(error(cause instanceof Error ? cause.message : 'Card inválido'));
      }
      return res.status(201).json(
        await prismaRepository.portalCard.create({
          data: {
            ...data,
            portal: { connect: { id: portal.id } },
            ...(image ? { image: { create: { bytes: image } } } : {}),
          },
          select: cardSelect,
        }),
      );
    });
    this.router.put('/:instanceName/cards/:cardId', authGuard.apikey, async (req, res) => {
      let data: ReturnType<typeof cardData>;
      let image: Awaited<ReturnType<typeof uploadedImage>>;
      try {
        data = cardData(req.body ?? {});
        image = await uploadedImage(req.body?.imageUpload);
      } catch (cause) {
        return res.status(400).json(error(cause instanceof Error ? cause.message : 'Card inválido'));
      }
      const result = await prismaRepository.$transaction(async (tx) => {
        const result = await tx.portalCard.updateMany({
          where: { id: req.params.cardId, portal: { Instance: { name: req.params.instanceName } } },
          data,
        });
        if (result.count && image !== undefined) {
          if (image === null) await tx.portalCardImage.deleteMany({ where: { cardId: req.params.cardId } });
          else
            await tx.portalCardImage.upsert({
              where: { cardId: req.params.cardId },
              create: { cardId: req.params.cardId, bytes: image },
              update: { bytes: image },
            });
        }
        return result;
      });
      return result.count ? res.json({ updated: true }) : res.status(404).json(error('Card não encontrado'));
    });
    this.router.delete('/:instanceName/cards/:cardId', authGuard.apikey, async (req, res) => {
      const result = await prismaRepository.portalCard.deleteMany({
        where: { id: req.params.cardId, portal: { Instance: { name: req.params.instanceName } } },
      });
      return result.count ? res.status(204).send() : res.status(404).json(error('Card não encontrado'));
    });
  }
}
