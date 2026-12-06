// pt-BR source catalog: vaults.

export const messages = {
	title: 'Cofres',
	eyebrow: 'Conteúdo',
	subtitle: 'Os cofres hospedados aqui, com dono, membros, tamanho e a última mudança. O conteúdo das notas não aparece.',
	deleted: 'Cofre “{name}” apagado.',
	searchLabel: 'Buscar cofres',
	searchPlaceholder: 'Buscar por identificador ou nome',
	clear: 'Limpar',
	emptySearchTitle: 'Nenhum cofre com essa busca',
	emptyTitle: 'Nenhum cofre ainda',
	emptySearchDesc: 'Tente outro trecho do identificador ou do nome.',
	emptyDesc: 'Os cofres aparecem aqui quando alguém criar o primeiro.',
	roles: {
		home: 'origem',
		follower: 'seguidor'
	},
	badges: { mirror: 'espelho', publish: 'publicado' },
	cols: {
		vault: 'Cofre',
		owner: 'Dono',
		members: 'Membros',
		notes: 'Notas',
		size: 'Tamanho (CRDT)',
		sizeShort: 'Tamanho',
		lastChange: 'Última mudança',
		federation: 'Federação'
	},
	pagerLabel: 'Páginas de cofres',
	orderHint: 'Em ordem de identificador. As barras comparam os cofres desta página.',
	detail: {
		pageTitle: '{slug} · Cofres',
		notFound: 'Cofre não encontrado: talvez já tenha sido apagado.',
		crumbs: 'Trilha',
		owner: 'dono',
		ownerPill: 'dono',
		createdOn: 'criado em {date}',
		federated: 'federado · {role}',
		deleteBtn: 'Apagar cofre',
		facts: {
			notes: 'Notas',
			size: 'Tamanho (CRDT)',
			members: 'Membros',
			federatedMembers: '+ {n} federados',
			lastChange: 'Última mudança',
			seq: 'Sequência',
			invites: 'Convites válidos'
		},
		members: {
			title: 'Membros',
			empty: 'Sem membros locais',
			person: 'Pessoa',
			role: 'Papel',
			joined: 'Entrou',
			rolesLabel: 'Papéis do cofre',
			seedRole: 'papel padrão',
			customRole: 'papel personalizado',
			custom: 'personalizado'
		},
		invites: {
			title: 'Convites',
			unavailable: 'Convites indisponíveis agora.',
			emptyTitle: 'Nenhum convite',
			emptyDesc: 'Convites são criados pelos admins do cofre, no app.',
			invite: 'Convite',
			state: 'Estado',
			uses: 'Usos',
			expires: 'Expira',
			actions: 'Ações',
			hashTitle: 'Identificador (hash), não o link',
			roleBy: '· {role} · por {user}',
			usesOf: '{used} de {max}',
			revoke: 'Revogar'
		},
		federations: {
			title: 'Federação',
			peer: 'Par',
			role: 'Papel',
			state: 'Estado',
			seq: 'Seq.',
			actions: 'Ações',
			revoke: 'Revogar'
		},
		activity: {
			title: 'Atividade',
			openIn: 'Auditoria deste cofre',
			unavailable: 'Auditoria indisponível agora.',
			empty: 'Nada registrado para este cofre.'
		},
		delete: {
			title: 'Apagar o cofre {slug}?',
			confirm: 'Apagar para sempre',
			typeLabel: 'Para confirmar, digite o identificador do cofre',
			typeError: 'Digite o identificador (slug) do cofre exatamente para confirmar.',
			message: 'Cofre “{slug}” apagado.',
			body: 'Apaga {notes}, os papéis, {members}, os convites, os vínculos de federação e o diretório do cofre no disco. Não há como desfazer (só o backup).',
			notes: {
				one: '{n} nota',
				other: '{n} notas'
			},
			membersCount: {
				one: '{n} membro',
				other: '{n} membros'
			}
		},
		revokeInvite: {
			title: 'Revogar o convite {id}?',
			confirm: 'Revogar convite',
			body: 'O link deixa de valer na hora: quem ainda não entrou por ele não entra mais. Quem já entrou continua membro.',
			invalid: 'Convite inválido.',
			message: 'Convite revogado: o link deixa de valer.'
		},
		revokeFederation: {
			title: 'Revogar a federação com {peer}?',
			confirm: 'Revogar',
			body: 'O vínculo para de sincronizar. O cofre local fica; o registro continua, como revogado. Para voltar, é preciso federar de novo.',
			invalid: 'Vínculo inválido.',
			notFound: 'Vínculo não encontrado neste cofre.',
			typeError: 'Digite o identificador do cofre exatamente para confirmar.',
			message: 'Federação com {peer} revogada.'
		}
	}
};
