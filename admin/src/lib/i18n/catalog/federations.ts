// pt-BR source catalog: federations.

export const messages = {
	title: 'Federações',
	eyebrow: 'Conteúdo',
	subtitle: 'Vínculos de cofres deste servidor com outros servidores lumi. O papel é o deste servidor: origem guarda o cofre, seguidor espelha.',
	showAll: 'Mostrar todas',
	activeNote: '{n} ativo(s) nesta página. “Pendentes” conta as mudanças de controle que o seguidor ainda não confirmou.',
	emptyTitle: 'Nenhum vínculo de federação',
	emptyDesc: 'Quando um cofre for federado com outro servidor, o vínculo aparece aqui.',
	roles: {
		home: 'origem',
		follower: 'seguidor'
	},
	cols: {
		vault: 'Cofre',
		peer: 'Par',
		role: 'Papel',
		state: 'Estado',
		acked: 'Seq. confirmada',
		pending: 'Pendentes',
		jurisdiction: 'Jurisdição',
		created: 'Criado',
		actions: 'Ações'
	},
	revoke: 'Revogar',
	pagerLabel: 'Páginas de federações',
	dialog: {
		title: 'Revogar a federação de {slug}?',
		confirm: 'Revogar',
		typeLabel: 'Para confirmar, digite o identificador do cofre',
		bodyHead: 'O vínculo com',
		bodyTail: 'para de sincronizar. O cofre local fica; o registro do vínculo continua, como revogado. Não há como reativar: seria preciso federar de novo.',
		invalid: 'Vínculo inválido.',
		notFound: 'Vínculo não encontrado: talvez já tenha sido revogado.',
		typeError: 'Digite o identificador do cofre exatamente para confirmar.',
		message: 'Federação do cofre “{slug}” com {peer} revogada.'
	}
};
