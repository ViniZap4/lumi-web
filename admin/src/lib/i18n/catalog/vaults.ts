// pt-BR source catalog: vaults.

export const messages = {
	kinds: {
		standard: 'Padrão',
		personal: 'Pessoal',
		group: 'De grupo',
		org: 'Da organização'
	},
	title: 'Livros',
	subtitle: 'Os livros hospedados aqui, com dono, membros, tamanho e a última mudança. O conteúdo das notas não aparece.',
	deleted: 'Livro “{name}” apagado.',
	searchLabel: 'Buscar livros',
	searchPlaceholder: 'Buscar por identificador ou nome',
	clear: 'Limpar',
	emptySearchTitle: 'Nenhum livro com essa busca',
	emptyTitle: 'Nenhum livro ainda',
	emptySearchDesc: 'Tente outro trecho do identificador ou do nome.',
	emptyDesc: 'Os livros aparecem aqui quando alguém criar o primeiro.',
	roles: {
		home: 'origem',
		follower: 'seguidor'
	},
	badges: { mirror: 'espelho', publish: 'publicado' },
	cols: {
		vault: 'Livro',
		owner: 'Dono',
		members: 'Membros',
		notes: 'Notas',
		size: 'Tamanho (CRDT)',
		sizeShort: 'Tamanho',
		lastChange: 'Última mudança',
		federation: 'Federação'
	},
	pagerLabel: 'Páginas de livros',
	orderHint: 'Em ordem de identificador. As barras comparam os livros desta página.',
	detail: {
		access: {
			title: 'Acesso e tipo',
			matrix: 'Ver na matriz de acesso',
			kind: 'Tipo',
			ownerGroup: 'Grupo dono',
			readOnly: 'Somente leitura',
			yes: 'Sim',
			no: 'Não',
			personal: 'Livro pessoal: o painel mostra só metadados (dono, tamanho, contagens). Ninguém pode entrar, receber concessão, exportar ou mudar o tipo daqui (LGPD).',
			unavailable: 'Não deu para ler as concessões agora.',
			noGrants: 'Sem concessões',
			noGrantsDesc: 'Só os membros diretos alcançam este livro.',
			subject: 'Para quem',
			role: 'Papel',
			inherit: 'Subgrupos',
			inheritShort: 'herdam',
			noInheritShort: 'não herdam',
			actions: 'Ações',
			orgSubject: 'Toda a organização (sem convidados)',
			groupSubject: 'Um grupo',
			otherGroup: 'Outro grupo',
			group: 'Grupo',
			noInherit: 'Sem herança: só membros diretos do grupo, não dos subgrupos',
			addGrant: 'Nova concessão',
			grantTitle: 'Conceder acesso a {slug}',
			grantConfirm: 'Conceder',
			grantHint: 'Papéis que gerenciam (membros, papéis, livro) pedem sua senha. Concessão a si mesmo é avisada aos admins do livro.',
			grantInvalid: 'Concessão inválida.',
			grantMessage: 'Concessão salva: o acesso muda em até 5 s.',
			grantRemoved: 'Concessão removida: quem dependia dela perde o acesso em até 5 s.',
			removeGrant: 'Remover',
			removeTitle: 'Remover a concessão de {subject}?',
			removeBody: 'Quem só alcançava o livro por esta concessão perde o acesso na hora; conexões abertas fecham em até 5 s.',
			changeKind: 'Mudar tipo',
			kindTitle: 'Tipo de {slug}',
			kindConfirm: 'Mudar tipo',
			kindHint: 'Um livro nunca vira pessoal por aqui, e livros federados não mudam de tipo. Pede sua senha.',
			kindInvalid: 'Tipo inválido.',
			kindNeedsGroup: 'Escolha o grupo dono.',
			kindMessage: 'Tipo do livro atualizado.',
			readOnlySet: 'Deixar somente leitura',
			readOnlyClear: 'Liberar escrita',
			readOnlySetBody: 'Todos passam a só ler e comentar, menos quem gerencia o livro. Edições abertas fecham em até 5 s.',
			readOnlyClearBody: 'Volta a valer o papel de cada pessoa.',
			readOnlyOn: 'Livro somente leitura.',
			readOnlyOff: 'Escrita liberada.',
			selfAdd: 'Entrar no livro',
			selfAddTitle: 'Entrar em {slug} como admin da organização?',
			selfAddBody: 'Você vira membro direto com o papel escolhido. Fica na auditoria e todos os admins do livro são avisados. Pede sua senha.',
			selfAddMessage: 'Você entrou no livro; os admins dele foram avisados.'
		},
		pageTitle: '{slug} · Livros',
		notFound: 'Livro não encontrado: talvez já tenha sido apagado.',
		owner: 'dono',
		ownerPill: 'dono',
		createdOn: 'criado em {date}',
		federated: 'federado · {role}',
		deleteBtn: 'Apagar livro',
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
			rolesLabel: 'Papéis do livro',
			seedRole: 'papel padrão',
			customRole: 'papel personalizado',
			custom: 'personalizado'
		},
		invites: {
			title: 'Convites',
			unavailable: 'Convites indisponíveis agora.',
			emptyTitle: 'Nenhum convite',
			emptyDesc: 'Convites são criados pelos admins do livro, no app.',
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
		folders: {
			title: 'Pastas restritas',
			hint: 'Mostra o prefixo, quem entra e quantas notas há; nunca os caminhos das notas. Toda mudança pede sua senha.',
			managedInApp: 'O painel cria e apaga regras; quem entra numa pasta existente é mudado pelos gestores dela, no app.',
			readOnly: {
				standard: 'Livro padrão: as regras de pasta são do dono e dos gestores de cada pasta. O painel só muda regras em livros de grupo ou da organização.',
				mirror: 'Espelho de outro servidor: as regras de pasta mudam só no servidor de origem. O painel só mostra.'
			},
			prefix: 'Pasta',
			subjects: 'Quem entra',
			notes: 'Notas',
			emptyTitle: 'Nenhuma pasta restrita',
			emptyDesc: 'Todas as pastas deste livro seguem o acesso do livro.',
			unavailable: 'Este servidor ainda não informa pastas restritas.',
			personal: 'Livro pessoal: as pastas restritas não aparecem para administradores.',
			error: 'Não foi possível ler as pastas restritas agora.',
			ownerOnly: 'Só o dono',
			org: 'Organização',
			kinds: {
				user: 'Pessoa',
				group: 'Grupo',
				org: 'Organização',
				remote_user: 'Pessoa de outro servidor',
				remote_group: 'Grupo de outro servidor'
			},
			levels: {
				read: 'leitura',
				write: 'escrita'
			},
			noteCount: {
				one: '{n} nota',
				other: '{n} notas'
			},
			actions: 'Ações',
			add: 'Nova regra',
			delete: 'Apagar',
			addManager: 'Gestor',
			form: {
				createTitle: 'Nova pasta restrita em {slug}',
				create: 'Criar regra',
				prefix: 'Pasta',
				prefixHint: 'Caminho da pasta dentro do livro, como RH/ ou RH/Salários/. Pastas aninhadas só estreitam o acesso.',
				who: 'Quem entra',
				whoHint: 'Ao menos um gestor (escrita). Admins do livro, da organização e do servidor não entram sozinhos.',
				kind: 'Tipo',
				subject: 'Quem',
				level: 'Nível',
				pick: 'Escolha…',
				addRow: 'Adicionar linha',
				removeRow: 'Tirar {name}',
				rekey: 'Notas que já estão nessa pasta ganham ids novos e opacos; links pelo id antigo deixam de abrir. Links por caminho ou título continuam.',
				created: 'Pasta {prefix} restrita.',
				badPrefix: 'Caminho de pasta inválido: use algo como RH/, sem .. nem caracteres de controle.',
				badACL: 'Lista de acesso inválida: confira cada linha.',
				emptyACL: 'Coloque ao menos uma pessoa ou grupo na lista.',
				duplicate: 'O mesmo sujeito aparece duas vezes na lista.',
				noManager: 'Coloque ao menos um gestor (nível escrita), senão ninguém consegue mudar a regra.',
				gone: 'Essa regra não existe mais neste livro. Recarregue a página.',
				unsupported: 'Este servidor ainda não aceita mudanças de pastas restritas pelo painel.'
			},
			remove: {
				title: 'Apagar a regra de {prefix}?',
				body: 'As notas continuam no lugar e voltam a seguir o acesso do livro: quem lê o livro passa a ver essa pasta.',
				typeError: 'O caminho digitado não confere.',
				message: 'Regra de {prefix} apagada.'
			},
			manager: {
				title: 'Adicionar gestor a {prefix}',
				body: 'Para quando todos os gestores saíram. A pessoa ou o grupo ganha nível escrita nessa pasta; quem continua na lista e os admins do livro são avisados.',
				confirm: 'Adicionar gestor',
				message: 'Gestor adicionado a {prefix}.'
			}
		},
		activity: {
			title: 'Atividade',
			openIn: 'Auditoria deste livro',
			unavailable: 'Auditoria indisponível agora.',
			empty: 'Nada registrado para este livro.'
		},
		delete: {
			title: 'Apagar o livro {slug}?',
			confirm: 'Apagar para sempre',
			typeLabel: 'Para confirmar, digite o identificador do livro',
			typeError: 'Digite o identificador (slug) do livro exatamente para confirmar.',
			message: 'Livro “{slug}” apagado.',
			body: 'Apaga {notes}, os papéis, {members}, os convites, os vínculos de federação e o diretório do livro no disco. Não há como desfazer (só o backup).',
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
			body: 'O vínculo para de sincronizar. O livro local fica; o registro continua, como revogado. Para voltar, é preciso federar de novo.',
			invalid: 'Vínculo inválido.',
			notFound: 'Vínculo não encontrado neste livro.',
			typeError: 'Digite o identificador do livro exatamente para confirmar.',
			message: 'Federação com {peer} revogada.'
		}
	}
};
