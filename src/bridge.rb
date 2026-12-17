require 'js'
require 'json'
$LOAD_PATH.unshift('/app/lib', '/app/lib/concurrent-ruby')
require 'bcdice'

# Browser transport only. The upstream game system, translations and RNG are unchanged.
module BCDiceWasmLazyRequire
  def require(feature)
    path = feature.to_s
    JS.global.__esnyaBCDiceWasmFetchFeature(path).await if path.start_with?('bcdice/game_system/')
    super(feature)
  end
  private :require
end
Kernel.prepend(BCDiceWasmLazyRequire)

module BCDiceWasmBridge
  def self.call(args)
    Array(args['prerequisites']).each { |feature| require("bcdice/game_system/#{feature}") }
    system = BCDice.dynamic_load(args.fetch('id'))
    raise "Unknown game: #{args['id']}" unless system
    return {id: system::ID, name: system::NAME, help: system::HELP_MESSAGE} if args['operation'] == 'help'

    result = system.new(args.fetch('command')).eval
    result && {
      text: result.text, rands: result.rands,
      detailedRands: result.detailed_rands.map(&:to_h),
      secret: result.secret?, success: result.success?, failure: result.failure?,
      critical: result.critical?, fumble: result.fumble?,
    }
  end
end
