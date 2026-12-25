VITORCRF1 ROLETA — INSTALAÇÃO

1. Instale Node.js LTS.
2. Extraia a pasta do projeto.
3. Abra o terminal dentro da pasta.
4. Execute: npm install
5. Copie .env.example para .env.
6. Altere ADMIN_PASSWORD no arquivo .env para uma senha sua.
7. Execute: npm start
8. Abra http://localhost:3000

PÁGINAS
- Cadastro: /
- Roleta pública: /roleta
- Painel administrativo: /admin

PUBLICAÇÃO NO RENDER
- Crie um repositório GitHub novo e envie os arquivos.
- No Render, crie um Web Service conectado ao repositório.
- Build Command: npm install
- Start Command: npm start
- Configure a variável ADMIN_PASSWORD no Render.
- Configure PORT somente se o Render solicitar; normalmente ele fornece PORT automaticamente.

IMPORTANTE SOBRE DADOS
Este modelo grava os dados em data.json. Em hospedagens com disco efêmero, os dados podem ser perdidos em reinicializações ou novos deploys. Para uso contínuo no Render, configure um Persistent Disk e adapte DATA_FILE para o caminho do disco, ou conecte um banco de dados persistente.

SORTEIO
A escolha do participante eliminado é feita no servidor usando crypto.randomInt, sem escolha manual do administrador. O botão do painel apenas solicita a próxima eliminação. O projeto é destinado a uma brincadeira gratuita, sem apostas ou prêmios em dinheiro.
