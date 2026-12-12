DOCS ?= ../scyther-docs
CHART ?= ../scyther-chart

.PHONY: sync-contracts check-contracts sync-fixtures

sync-contracts:
	cp $(DOCS)/docs/contracts/*.json contracts/
	cp $(DOCS)/docs/contracts/examples/*.json contracts/examples/

check-contracts:
	diff -r --exclude=README.md $(DOCS)/docs/contracts contracts

sync-fixtures:
	cp $(CHART)/local/rabbitmq/definitions.json $(CHART)/local/rabbitmq/rabbitmq.conf test/fixtures/
