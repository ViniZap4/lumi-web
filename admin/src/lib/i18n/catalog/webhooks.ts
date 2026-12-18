// pt-BR source catalog: webhooks (outbound book webhooks, server-wide view, SPEC-EVENTS §11).

export const messages = {
	title: 'Webhooks',
	eyebrow: 'Integrações',
	subtitle: 'Integrações dos livros deste servidor. Só o destino (host e caminho mascarado), o estado e as contagens: nunca o endereço inteiro, o segredo ou o conteúdo enviado.',
	unavailableTitle: 'Este servidor não envia webhooks',
	unavailableDesc: 'A camada de webhooks não está ligada (LUMI_WEBHOOKS_ENABLED).',
	emptyTitle: 'Nenhuma integração',
	emptyDesc: 'Quem administra um livro cria integrações em Configurações do livro → Integrações.',
	filterLabel: 'Estado',
	filterAll: 'Todos',
	stats: {
		active: 'Ativas',
		paused: 'Pausadas',
		disabled: 'Desativadas',
		pending: 'Entregas na fila',
		dead: 'Falhas definitivas',
		oldest: 'Mais antiga na fila'
	},
	cols: {
		destination: 'Destino',
		book: 'Livro',
		types: 'Eventos',
		state: 'Estado',
		lastOk: 'Última entrega',
		rate: 'Sucesso 24 h',
		queue: 'Fila / falhas',
		actions: 'Ações'
	},
	states: { active: 'ativa', paused: 'pausada', disabled: 'desativada' },
	reasons: {
		failing: 'falhando há 5 dias',
		owner_lost_access: 'dono perdeu o acesso',
		gone: 'destino respondeu 410',
		admin: 'desativada por admin',
		policy: 'política da organização'
	},
	failingSince: 'falhando desde {when}',
	never: 'nunca',
	owner: 'dono {id}',
	actions: { pause: 'Pausar', resume: 'Retomar', disable: 'Desativar', delete: 'Apagar' },
	dialog: {
		pauseTitle: 'Pausar a integração com {host}?',
		pauseBody: 'Nada é enviado nem enfileirado até retomar; ao retomar, ela continua do registro dentro da retenção.',
		resumeTitle: 'Retomar a integração com {host}?',
		resumeBody: 'Uma integração desativada é verificada de novo (ping com desafio) antes de voltar.',
		disableTitle: 'Desativar a integração com {host}?',
		disableBody: 'As entregas na fila são descartadas. O dono e os admins do livro são avisados.',
		deleteTitle: 'Apagar a integração com {host}?',
		deleteBody: 'O segredo e as entregas somem. O dono e os admins do livro são avisados.',
		typeHost: 'Digite o host para confirmar'
	},
	done: {
		pause: 'Integração com {host} pausada.',
		resume: 'Integração com {host} retomada.',
		disable: 'Integração com {host} desativada.',
		delete: 'Integração com {host} apagada.'
	},
	errors: {
		gone: 'Essa integração não existe mais.',
		unverified: 'O destino não confirmou o desafio; a integração continua desativada.'
	}
};
