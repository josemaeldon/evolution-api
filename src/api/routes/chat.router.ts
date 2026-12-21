import { RouterBroker } from '@api/abstract/abstract.router';
import {
  ArchiveChatDto,
  BlockUserDto,
  ChatRemoteJidDto,
  DeleteMessage,
  ForwardMessageDto,
  getBase64FromMediaMessageDto,
  MarkChatUnreadDto,
  NumberDto,
  PrivacySettingDto,
  ProfileNameDto,
  ProfilePictureDto,
  ProfileStatusDto,
  ReadMessageDto,
  SaveContactDto,
  SendPresenceDto,
  SubscribePresenceDto,
  UpdateMessageDto,
  WhatsAppNumberDto,
} from '@api/dto/chat.dto';
import { InstanceDto } from '@api/dto/instance.dto';
import { Query } from '@api/repository/repository.service';
import { chatController, prismaRepository } from '@api/server.module';
import { enforceDeskAssignment } from '@api/services/desk.service';
import { loadProfileAvatar, normalizeAvatarJid, profileAvatarCache, refreshAvatarUrl } from '@api/services/profile-avatar.service';
import { managerSender, recordManagerSender, runIdempotentSend } from '@api/services/manager-message.service';
import { Contact, Message, MessageUpdate } from '@prisma/client';
import {
  archiveChatSchema,
  blockUserSchema,
  chatRemoteJidSchema,
  contactValidateSchema,
  deleteMessageSchema,
  forwardMessageSchema,
  markChatUnreadSchema,
  messageUpSchema,
  messageValidateSchema,
  presenceSchema,
  privacySettingsSchema,
  profileNameSchema,
  profilePictureSchema,
  profileSchema,
  profileStatusSchema,
  readMessageSchema,
  saveContactSchema,
  subscribePresenceSchema,
  updateMessageSchema,
  whatsappNumberSchema,
} from '@validate/validate.schema';
import { RequestHandler, Router } from 'express';

import { HttpStatus } from './index.router';

export class ChatRouter extends RouterBroker {
  constructor(...guards: RequestHandler[]) {
    super();
    this.router
      .get(this.routerPath('quickMessages'), ...guards, async (req, res) => {
        const instance = await prismaRepository.instance.findUnique({
          where: { name: req.params.instanceName },
          select: { id: true },
        });
        if (!instance) return res.status(HttpStatus.NOT_FOUND).json({ error: 'Instância não encontrada' });
        const messages = await prismaRepository.quickMessage.findMany({
          where: { instanceId: instance.id },
          orderBy: [{ title: 'asc' }, { createdAt: 'asc' }],
          select: { id: true, title: true, text: true },
        });
        return res.status(HttpStatus.OK).json(messages);
      })
      .post(this.routerPath('quickMessages'), ...guards, async (req, res) => {
        const title = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
        const messageText = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
        if (!title || title.length > 80 || !messageText || messageText.length > 10000) {
          return res
            .status(HttpStatus.BAD_REQUEST)
            .json({ error: 'Informe um título de até 80 caracteres e uma mensagem de até 10.000 caracteres' });
        }
        const instance = await prismaRepository.instance.findUnique({
          where: { name: req.params.instanceName },
          select: { id: true },
        });
        if (!instance) return res.status(HttpStatus.NOT_FOUND).json({ error: 'Instância não encontrada' });
        if ((await prismaRepository.quickMessage.count({ where: { instanceId: instance.id } })) >= 200) {
          return res.status(HttpStatus.BAD_REQUEST).json({ error: 'Limite de 200 mensagens rápidas por instância' });
        }
        const message = await prismaRepository.quickMessage.create({
          data: { instanceId: instance.id, title, text: messageText },
          select: { id: true, title: true, text: true },
        });
        return res.status(HttpStatus.CREATED).json(message);
      })
      .put('/quickMessages/:instanceName/:messageId', ...guards, async (req, res) => {
        const title = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
        const messageText = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
        if (!title || title.length > 80 || !messageText || messageText.length > 10000) {
          return res
            .status(HttpStatus.BAD_REQUEST)
            .json({ error: 'Informe um título de até 80 caracteres e uma mensagem de até 10.000 caracteres' });
        }
        const instance = await prismaRepository.instance.findUnique({
          where: { name: req.params.instanceName },
          select: { id: true },
        });
        if (!instance) return res.status(HttpStatus.NOT_FOUND).json({ error: 'Instância não encontrada' });
        const changed = await prismaRepository.quickMessage.updateMany({
          where: { id: req.params.messageId, instanceId: instance.id },
          data: { title, text: messageText },
        });
        if (!changed.count) return res.status(HttpStatus.NOT_FOUND).json({ error: 'Mensagem rápida não encontrada' });
        return res.status(HttpStatus.OK).json({ id: req.params.messageId, title, text: messageText });
      })
      .delete('/quickMessages/:instanceName/:messageId', ...guards, async (req, res) => {
        const instance = await prismaRepository.instance.findUnique({
          where: { name: req.params.instanceName },
          select: { id: true },
        });
        if (!instance) return res.status(HttpStatus.NOT_FOUND).json({ error: 'Instância não encontrada' });
        const changed = await prismaRepository.quickMessage.deleteMany({
          where: { id: req.params.messageId, instanceId: instance.id },
        });
        if (!changed.count) return res.status(HttpStatus.NOT_FOUND).json({ error: 'Mensagem rápida não encontrada' });
        return res.status(204).send();
      })
      .post(this.routerPath('whatsappNumbers'), ...guards, async (req, res) => {
        try {
          const response = await this.dataValidate<WhatsAppNumberDto>({
            request: req,
            schema: whatsappNumberSchema,
            ClassRef: WhatsAppNumberDto,
            execute: (instance, data) => chatController.whatsappNumber(instance, data),
          });

          return res.status(HttpStatus.OK).json(response);
        } catch (error) {
          console.log(error);
          return res.status(HttpStatus.BAD_REQUEST).json(error);
        }
      })
      .post(this.routerPath('markMessageAsRead'), ...guards, async (req, res) => {
        const response = await this.dataValidate<ReadMessageDto>({
          request: req,
          schema: readMessageSchema,
          ClassRef: ReadMessageDto,
          execute: (instance, data) => chatController.readMessage(instance, data),
        });

        return res.status(HttpStatus.CREATED).json(response);
      })
      .post(this.routerPath('archiveChat'), ...guards, async (req, res) => {
        const response = await this.dataValidate<ArchiveChatDto>({
          request: req,
          schema: archiveChatSchema,
          ClassRef: ArchiveChatDto,
          execute: (instance, data) => chatController.archiveChat(instance, data),
        });

        return res.status(HttpStatus.CREATED).json(response);
      })
      .post(this.routerPath('markChatUnread'), ...guards, async (req, res) => {
        const response = await this.dataValidate<MarkChatUnreadDto>({
          request: req,
          schema: markChatUnreadSchema,
          ClassRef: MarkChatUnreadDto,
          execute: (instance, data) => chatController.markChatUnread(instance, data),
        });

        return res.status(HttpStatus.CREATED).json(response);
      })
      .delete(this.routerPath('deleteMessageForEveryone'), ...guards, async (req, res) => {
        const response = await this.dataValidate<DeleteMessage>({
          request: req,
          schema: deleteMessageSchema,
          ClassRef: DeleteMessage,
          execute: (instance, data) => chatController.deleteMessage(instance, data),
        });

        return res.status(HttpStatus.CREATED).json(response);
      })
      .post(this.routerPath('forwardMessage'), ...guards, enforceDeskAssignment, async (req, res) => {
        const response = await runIdempotentSend(req, async () => {
          const sender = await managerSender(req);
          const sent = await this.dataValidate<ForwardMessageDto>({
            request: req,
            schema: forwardMessageSchema,
            ClassRef: ForwardMessageDto,
            execute: (instance, data) => chatController.forwardMessage(instance, data),
          });
          return recordManagerSender(req.params.instanceName, sent, sender, false);
        });

        return res.status(HttpStatus.CREATED).json(response);
      })
      .post(this.routerPath('fetchProfilePictureUrl'), ...guards, async (req, res) => {
        const response = await this.dataValidate<NumberDto>({
          request: req,
          schema: profilePictureSchema,
          ClassRef: NumberDto,
          execute: (instance, data) => chatController.fetchProfilePicture(instance, data),
        });

        return res.status(HttpStatus.OK).json(response);
      })
      // The Manager never loads expiring WhatsApp CDN URLs directly.
      .post(this.routerPath('fetchProfilePictureImage'), ...guards, async (req, res) => {
        res.set('Cache-Control', 'private, no-store');
        const jid = normalizeAvatarJid(req.body?.number);
        if (!jid) return res.sendStatus(HttpStatus.BAD_REQUEST);
        const instance = await prismaRepository.instance.findUnique({
          where: { name: req.params.instanceName },
          select: { id: true, name: true, ownerJid: true, profilePicUrl: true },
        });
        if (!instance) return res.sendStatus(HttpStatus.NOT_FOUND);
        const image = await profileAvatarCache.get(instance.id + '|' + jid, async () => {
          const contact = await prismaRepository.contact.findUnique({
            where: { remoteJid_instanceId: { remoteJid: jid, instanceId: instance.id } },
            select: { profilePicUrl: true },
          });
          const self = normalizeAvatarJid(instance.ownerJid) === jid;
          return loadProfileAvatar(
            contact?.profilePicUrl || (self ? instance.profilePicUrl : null),
            async () => refreshAvatarUrl(instance.id, async () =>
              (await chatController.fetchProfilePicture({ instanceName: instance.name } as InstanceDto, { number: jid })).profilePictureUrl),
            async url => {
              if (url.length > 500 || !contact) return;
              await prismaRepository.contact.updateMany({
                where: { remoteJid: jid, instanceId: instance.id, profilePicUrl: contact.profilePicUrl },
                data: { profilePicUrl: url },
              });
            },
          );
        });
        if (!image) return res.status(204).end();
        res.set('X-Content-Type-Options', 'nosniff');
        return res.type(image.contentType).send(image.body);
      })
      .post(this.routerPath('getBase64FromMediaMessage'), ...guards, async (req, res) => {
        const response = await this.dataValidate<getBase64FromMediaMessageDto>({
          request: req,
          schema: null,
          ClassRef: getBase64FromMediaMessageDto,
          execute: (instance, data) => chatController.getBase64FromMediaMessage(instance, data),
        });

        return res.status(HttpStatus.CREATED).json(response);
      })
      // TODO: corrigir updateMessage para medias tambem
      .post(this.routerPath('updateMessage'), ...guards, async (req, res) => {
        const response = await this.dataValidate<UpdateMessageDto>({
          request: req,
          schema: updateMessageSchema,
          ClassRef: UpdateMessageDto,
          execute: (instance, data) => chatController.updateMessage(instance, data),
        });

        return res.status(HttpStatus.OK).json(response);
      })
      .post(this.routerPath('sendPresence'), ...guards, async (req, res) => {
        const response = await this.dataValidate<null>({
          request: req,
          schema: presenceSchema,
          ClassRef: SendPresenceDto,
          execute: (instance, data) => chatController.sendPresence(instance, data),
        });

        return res.status(HttpStatus.CREATED).json(response);
      })
      .post(this.routerPath('subscribePresence'), ...guards, async (req, res) => {
        const response = await this.dataValidate<SubscribePresenceDto>({
          request: req,
          schema: subscribePresenceSchema,
          ClassRef: SubscribePresenceDto,
          execute: (instance, data) => chatController.subscribePresence(instance, data),
        });

        return res.status(HttpStatus.OK).json(response);
      })
      .post(this.routerPath('updateBlockStatus'), ...guards, async (req, res) => {
        const response = await this.dataValidate<BlockUserDto>({
          request: req,
          schema: blockUserSchema,
          ClassRef: BlockUserDto,
          execute: (instance, data) => chatController.blockUser(instance, data),
        });

        return res.status(HttpStatus.CREATED).json(response);
      })
      .post(this.routerPath('findContacts'), ...guards, async (req, res) => {
        const response = await this.dataValidate<Query<Contact>>({
          request: req,
          schema: contactValidateSchema,
          ClassRef: Query<Contact>,
          execute: (instance, data) => chatController.fetchContacts(instance, data),
        });

        return res.status(HttpStatus.OK).json(response);
      })
      .post(this.routerPath('saveContact'), ...guards, async (req, res) => {
        const response = await this.dataValidate<SaveContactDto>({
          request: req,
          schema: saveContactSchema,
          ClassRef: SaveContactDto,
          execute: (instance, data) => chatController.saveContact(instance, data),
        });
        return res.status(HttpStatus.OK).json(response);
      })
      .delete(this.routerPath('deleteContact'), ...guards, async (req, res) => {
        const response = await this.dataValidate<ChatRemoteJidDto>({
          request: req,
          schema: chatRemoteJidSchema,
          ClassRef: ChatRemoteJidDto,
          execute: (instance, data) => chatController.deleteContact(instance, data),
        });
        return res.status(HttpStatus.OK).json(response);
      })
      .delete(this.routerPath('deleteConversation'), ...guards, async (req, res) => {
        const response = await this.dataValidate<ChatRemoteJidDto>({
          request: req,
          schema: chatRemoteJidSchema,
          ClassRef: ChatRemoteJidDto,
          execute: (instance, data) => chatController.deleteConversation(instance, data),
        });
        return res.status(HttpStatus.OK).json(response);
      })
      .post(this.routerPath('findMessages'), ...guards, async (req, res) => {
        const response = await this.dataValidate<Query<Message>>({
          request: req,
          schema: messageValidateSchema,
          ClassRef: Query<Message>,
          execute: (instance, data) => chatController.fetchMessages(instance, data),
        });

        return res.status(HttpStatus.OK).json(response);
      })
      .post(this.routerPath('findStatusMessage'), ...guards, async (req, res) => {
        const response = await this.dataValidate<Query<MessageUpdate>>({
          request: req,
          schema: messageUpSchema,
          ClassRef: Query<MessageUpdate>,
          execute: (instance, data) => chatController.fetchStatusMessage(instance, data),
        });

        return res.status(HttpStatus.OK).json(response);
      })
      .get(this.routerPath('findContactStatuses'), ...guards, async (req, res) => {
        const response = await chatController.fetchContactStatuses(req.params as unknown as InstanceDto);
        return res.status(HttpStatus.OK).json(response);
      })
      .post(this.routerPath('findChats'), ...guards, async (req, res) => {
        const response = await this.dataValidate<Query<Contact>>({
          request: req,
          schema: contactValidateSchema,
          ClassRef: Query<Contact>,
          execute: (instance, data) => chatController.fetchChats(instance, data),
        });

        return res.status(HttpStatus.OK).json(response);
      })
      .get(this.routerPath('findChatByRemoteJid'), ...guards, async (req, res) => {
        const instance = req.params as unknown as InstanceDto;
        const { remoteJid } = req.query as unknown as { remoteJid: string };
        if (!remoteJid) {
          return res.status(HttpStatus.BAD_REQUEST).json({ error: 'remoteJid is a required query parameter' });
        }
        const response = await chatController.findChatByRemoteJid(instance, remoteJid);

        return res.status(HttpStatus.OK).json(response);
      })
      // Profile routes
      .post(this.routerPath('fetchBusinessProfile'), ...guards, async (req, res) => {
        const response = await this.dataValidate<ProfilePictureDto>({
          request: req,
          schema: profilePictureSchema,
          ClassRef: ProfilePictureDto,
          execute: (instance, data) => chatController.fetchBusinessProfile(instance, data),
        });

        return res.status(HttpStatus.OK).json(response);
      })
      .post(this.routerPath('fetchProfile'), ...guards, async (req, res) => {
        const response = await this.dataValidate<NumberDto>({
          request: req,
          schema: profileSchema,
          ClassRef: NumberDto,
          execute: (instance, data) => chatController.fetchProfile(instance, data),
        });

        return res.status(HttpStatus.OK).json(response);
      })
      .post(this.routerPath('updateProfileName'), ...guards, async (req, res) => {
        const response = await this.dataValidate<ProfileNameDto>({
          request: req,
          schema: profileNameSchema,
          ClassRef: ProfileNameDto,
          execute: (instance, data) => chatController.updateProfileName(instance, data),
        });

        return res.status(HttpStatus.OK).json(response);
      })
      .post(this.routerPath('updateProfileStatus'), ...guards, async (req, res) => {
        const response = await this.dataValidate<ProfileStatusDto>({
          request: req,
          schema: profileStatusSchema,
          ClassRef: ProfileStatusDto,
          execute: (instance, data) => chatController.updateProfileStatus(instance, data),
        });

        return res.status(HttpStatus.OK).json(response);
      })
      .post(this.routerPath('updateProfilePicture'), ...guards, async (req, res) => {
        const response = await this.dataValidate<ProfilePictureDto>({
          request: req,
          schema: profilePictureSchema,
          ClassRef: ProfilePictureDto,
          execute: (instance, data) => chatController.updateProfilePicture(instance, data),
        });

        return res.status(HttpStatus.OK).json(response);
      })
      .delete(this.routerPath('removeProfilePicture'), ...guards, async (req, res) => {
        const response = await this.dataValidate<ProfilePictureDto>({
          request: req,
          schema: profilePictureSchema,
          ClassRef: ProfilePictureDto,
          execute: (instance) => chatController.removeProfilePicture(instance),
        });

        return res.status(HttpStatus.OK).json(response);
      })
      .get(this.routerPath('fetchPrivacySettings'), ...guards, async (req, res) => {
        const response = await this.dataValidate<InstanceDto>({
          request: req,
          schema: null,
          ClassRef: InstanceDto,
          execute: (instance) => chatController.fetchPrivacySettings(instance),
        });

        return res.status(HttpStatus.OK).json(response);
      })
      .post(this.routerPath('updatePrivacySettings'), ...guards, async (req, res) => {
        const response = await this.dataValidate<PrivacySettingDto>({
          request: req,
          schema: privacySettingsSchema,
          ClassRef: PrivacySettingDto,
          execute: (instance, data) => chatController.updatePrivacySettings(instance, data),
        });

        return res.status(HttpStatus.CREATED).json(response);
      });
  }

  public readonly router: Router = Router();
}
