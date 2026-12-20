import { RouterBroker } from '@api/abstract/abstract.router';
import { OfficeHoursDto } from '@api/dto/office-hours.dto';
import { prismaRepository } from '@api/server.module';
import { findOfficeHours, saveOfficeHours } from '@api/services/office-hours.service';
import { NotFoundException } from '@exceptions';
import { officeHoursSchema } from '@validate/office-hours.schema';
import { RequestHandler, Router } from 'express';

export class OfficeHoursRouter extends RouterBroker {
  public readonly router: Router = Router();

  constructor(...guards: RequestHandler[]) {
    super();
    this.router.get(this.routerPath('find'), ...guards, async (req, res) => {
      const instance = await prismaRepository.instance.findUnique({
        where: { name: req.params.instanceName },
        select: { id: true },
      });
      if (!instance) throw new NotFoundException('Instância não encontrada');
      res.json(await findOfficeHours(instance.id));
    });
    this.router.post(this.routerPath('set'), ...guards, async (req, res) => {
      const result = await this.dataValidate<OfficeHoursDto>({
        request: req,
        schema: officeHoursSchema,
        ClassRef: OfficeHoursDto,
        execute: async (requested, data) => {
          const instance = await prismaRepository.instance.findUnique({
            where: { name: requested.instanceName },
            select: { id: true },
          });
          if (!instance) throw new NotFoundException('Instância não encontrada');
          return saveOfficeHours(instance.id, data);
        },
      });
      res.status(201).json(result);
    });
  }
}
