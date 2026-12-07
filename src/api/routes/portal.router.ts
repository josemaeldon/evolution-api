import { authGuard } from '@api/guards/auth.guard';
import { prismaRepository } from '@api/server.module';
import { Router } from 'express';

const categories = new Set(['agenda', 'lembrete', 'aviso', 'noticia']);
const error = (message: string) => ({ error: message });
const clean = (value: unknown, max: number): string | null =>
  typeof value === 'string' && value.trim().length <= max ? value.trim() : null;
function url(value: unknown): string | null {
  const text = clean(value ?? '', 2048);
  if (text === null) throw new Error('Link inválido');
  if (!text) return null;
  const parsed = new URL(text);
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password) throw new Error('Use um link HTTPS válido');
  return parsed.href.length <= 2048 ? parsed.href : (() => { throw new Error('Link muito longo'); })();
}
function cardData(body: Record<string, unknown>) {
  const title = clean(body.title, 160);
  const description = clean(body.description, 10000);
  const category = clean(body.category, 20);
  const eventDate = clean(body.eventDate ?? '', 16);
  const location = clean(body.location ?? '', 200);
  const position = body.position;
  if (!title || !description || !category || !categories.has(category) || eventDate === null ||
      (eventDate && !/^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?$/.test(eventDate)) ||
      location === null || typeof body.published !== 'boolean' ||
      typeof position !== 'number' || !Number.isInteger(position) || position < 0 || position > 100000) {
    throw new Error('Confira os campos do card');
  }
  return { title, description, category, eventDate: eventDate || null, location: location || null,
    imageUrl: url(body.imageUrl), linkUrl: url(body.linkUrl), published: body.published, position };
}
const orderBy = [{ position: 'asc' as const }, { createdAt: 'desc' as const }, { id: 'asc' as const }];
export class PortalRouter {
  public readonly router = Router();
  constructor() {
    this.router.get('/public/:portalId', async (req, res) => {
      const portal = await prismaRepository.contentPortal.findFirst({
        where: { Instance: { name: req.params.portalId }, published: true },
        select: { title: true, description: true, cards: {
          where: { published: true }, orderBy,
          select: { id: true, title: true, description: true, category: true, eventDate: true, location: true, imageUrl: true, linkUrl: true },
        } },
      });
      res.set('Cache-Control', 'no-store');
      return portal ? res.json(portal) : res.status(404).json(error('Portal indisponível'));
    });
    this.router.get('/:instanceName', authGuard.apikey, async (req, res) => {
      const instance = await prismaRepository.instance.findUnique({ where: { name: req.params.instanceName }, select: { id: true } });
      if (!instance) return res.status(404).json(error('Instância não encontrada'));
      return res.json(await prismaRepository.contentPortal.findUnique({ where: { instanceId: instance.id }, include: { cards: { orderBy } } }));
    });
    this.router.put('/:instanceName', authGuard.apikey, async (req, res) => {
      const instance = await prismaRepository.instance.findUnique({ where: { name: req.params.instanceName }, select: { id: true } });
      if (!instance) return res.status(404).json(error('Instância não encontrada'));
      const title = clean(req.body?.title, 160);
      const description = clean(req.body?.description ?? '', 1000);
      if (!title || description === null || typeof req.body?.published !== 'boolean') return res.status(400).json(error('Confira os dados do portal'));
      const data = { title, description, published: req.body.published as boolean };
      return res.json(await prismaRepository.contentPortal.upsert({ where: { instanceId: instance.id },
        create: { ...data, instanceId: instance.id }, update: data, include: { cards: { orderBy } } }));
    });
    this.router.post('/:instanceName/cards', authGuard.apikey, async (req, res) => {
      const portal = await prismaRepository.contentPortal.findFirst({ where: { Instance: { name: req.params.instanceName } }, select: { id: true } });
      if (!portal) return res.status(404).json(error('Configure o portal primeiro'));
      let data: ReturnType<typeof cardData>;
      try { data = cardData(req.body ?? {}); } catch (cause) { return res.status(400).json(error(cause instanceof Error ? cause.message : 'Card inválido')); }
      return res.status(201).json(await prismaRepository.portalCard.create({ data: { ...data, portalId: portal.id } }));
    });
    this.router.put('/:instanceName/cards/:cardId', authGuard.apikey, async (req, res) => {
      let data: ReturnType<typeof cardData>;
      try { data = cardData(req.body ?? {}); } catch (cause) { return res.status(400).json(error(cause instanceof Error ? cause.message : 'Card inválido')); }
      const result = await prismaRepository.portalCard.updateMany({
        where: { id: req.params.cardId, portal: { Instance: { name: req.params.instanceName } } }, data,
      });
      return result.count ? res.json({ updated: true }) : res.status(404).json(error('Card não encontrado'));
    });
    this.router.delete('/:instanceName/cards/:cardId', authGuard.apikey, async (req, res) => {
      const result = await prismaRepository.portalCard.deleteMany({ where: { id: req.params.cardId, portal: { Instance: { name: req.params.instanceName } } } });
      return result.count ? res.status(204).send() : res.status(404).json(error('Card não encontrado'));
    });
  }
}
