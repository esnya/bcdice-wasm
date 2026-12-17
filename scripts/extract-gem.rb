require 'fileutils'
require 'rubygems/package'
path, destination = ARGV
abort "usage: ruby extract-gem.rb GEM DESTINATION" unless path && destination
# The caller authenticates the exact gem byte stream before extracting. This is not gem install.
Gem::Package.new(path).extract_files(destination)
