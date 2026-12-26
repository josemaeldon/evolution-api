import type { PrismaRepository } from '@api/repository/repository.service';

export async function publicCompanyBrand(repository: PrismaRepository, instanceId: string) {
  const instance = await repository.instance.findUnique({
    where: { id: instanceId },
    select: { Company: { select: { name: true, logo: true } } },
  });
  return instance?.Company || null;
}
