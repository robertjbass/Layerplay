Pod::Spec.new do |s|
  s.name = 'LayerplayRouting'
  s.version = '1.0.0'
  s.summary = 'Local audio routing for Layerplay'
  s.license = { :type => 'Proprietary' }
  s.author = 'Layerplay'
  s.homepage = 'https://localhost/layerplay'
  s.source = { :path => '.' }
  s.platforms = { :ios => '16.4' }
  s.swift_version = '5.9'
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.source_files = '**/*.swift'
end
